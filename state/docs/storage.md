# How the accounts and the history are stored

What the [database](../README.md) is for, what comes in, how it lies on the disk, and what has gone wrong before. Comments in the code name the sections of this page.

"Measured" means on our server: 16 cores and two NVMe disks of 1.92 TB, with the node, the engine and the full replay beside it, at the end of December 2026.

## 1. The use

There are three kinds of data, and they have nothing in common:

| | written | read | size |
|---|---|---|---|
| Accounts and the lists made from them | once as a whole, then one batch every minute | single keys at random, short lists | 1.25 billion rows |
| History: blocks, transactions, lists by address | at the end, a block every 0.2 s | mostly the newest hour | about 200 million transactions a day without the votes |
| Small things: results, the state of the store itself | with the others | all the time | below 1 GB |

So there are three stores that share nothing but the disk, and none of them waits for another one.

What matters most about the accounts: **there is exactly one writer, and it writes once a minute.** Values come from snapshots only, never from blocks. So the store needs no locks between writers, no write-ahead log and no levels. An update that is lost can be fetched again.

## 2. What comes in

1. **A full snapshot**, rarely: at the first start, or when the updates can no longer be followed. An archive (tar, zstd) of 137 GB from a validator.
2. **A layer**: the newest incremental snapshot of a validator, about every 300 slots. It has the value at its slot S of all accounts written since its base B, not since the last layer. So it grows until the validators make a new base, about every 25,000 slots. That is every 90 minutes: a change of the base is an everyday event, not a rare one.
3. **Blocks**, from the node through the tap (section 7): raw transactions, no values, no results.
4. **Results** (did a transaction fail, and why): from the engine, and from the status caches inside the validators' snapshots.
5. **What transactions did** (balances, logs, inner instructions): from the engine. It is stored only after it has been held against the layers.

Three slots follow from this, and every answer names one of them: the *exact* slot X (the newest layer; every value is right there), the *contiguous* slot C (all blocks from X to C are known, so an account that none of them can write still has its value at C), and the *tip*. An account that a block after X could have written is "touched": its value is right at X and not known from there on. Answers are refused when X is 1,500 slots behind the tip.

## 3. Numbers

- 1,251,527,520 accounts, about 60 % of them token accounts.
- Files after the load: accounts 168 GB, lists 41 GB with what the first day has added.
- A layer lists 1.2 to 2.8 million accounts, the most just before the base changes. Only 75,000 to 225,000 of them have another value than in the layer before.
- From the first byte of a layer to the moment when all readers see it: 6 to 10 s. About half of that is reading and proving it, the other half the lists.
- About 130,000 accounts are touched between X and the tip.
- History: about 715 KB for a slot, with what the transactions did.
- The change log grows by about 1.4 GB an hour (~35 GB a day). Folding most-changed shards first, shortening the index delta log incrementally, avoiding redundant per-layer fingerprint flushes, and delta-encoding `exact_state.bin` between checkpoints brings total database writes well below 1 TB a day (down from ~4 TB a day).

## 4. Accounts

### Base and changes

**The base** is one sorted file for each of 1,024 parts of the key space (the first 10 bits of the key), written by the load. It is never changed in place.

- A small table in memory has the first 8 bytes of the first key of every page of about 16 KB, and leads to the right one. Every read is one read of the disk. There is nothing to look up in several levels.
- A row: key, lamports, owner, executable, rent epoch, data. It does not have the slot of the file that it came from (section 8).
- Pages are packed with LZ4 and have a checksum, and the file has one over its table.

**The changes** are what layers have brought since the base was written: a log of files of 1 GB, only appended to, and a table in memory from the key to the place of its newest version. A closed account has an entry that says so.

In the background, dirty parts of the base are folded one file at a time with no levels and nobody waiting on them. Instead of walking sequentially from shard 0 after every start:

- **Most-changed first (`pkg/accounts/compaction.blood`):** Each shard tracks its live dirty bytes and keys in O(1). A shard is folded in normal mode only once it accumulates meaningful dirty bytes relative to its base size (8% up to 16 MiB), picking the highest dirty-to-base-size yield so overwrites coalesce in the change log and ~165 MiB base files are not rewritten for a few KB of changes.
- **Log reclamation balance:** Each sealed 1 GB change-log segment tracks live bytes per shard. Once sealed segments pass the healthy bound (12 GiB), dead segments drop immediately (1 segment per tick), sparse segments (<= 15% live bytes when cheaper than folding their pinners) are reclaimed off-lock one segment per tick via a single-FD sequential raw read + CRC32C check (`begin_gc_oldest_sealed` -> `read_offlock` -> `finish_gc_segment`) so `stores_lock` never stalls on disk reads, and otherwise the heaviest pinner of the oldest sealed segment is folded first.
- **No post-restart storm:** Mainnet-sized stores pause 60 s after startup before background folding begins and persist compaction progress in an optional sidecar file (`accounts/compact_state.bin`, not listed in `accounts.desc`, ignored by older binaries).
- **Shard write-slot sidecars & supply cache:** Newly written or folded base shards emit an optional companion `accounts/base_<shard>_g<gen>.bssl` (`BSSL` v1, CRC32C-checked, outside `accounts.desc`) carrying per-account write slots so `changedSlot` stays populated after folding while older binaries open the store unchanged. Circulating supply counts persist in an optional CRC32C-checked `supply_cache.bin` (`BSUP1`) bounded strictly against the current slot and total supply, and startup removes abandoned `layers/*.part` files left by interrupted downloads.
- **No redundant per-layer fingerprint flush:** The live server keeps fingerprints in memory and writes one-shot `last-layer` (`PRINTS1`) only on clean shutdown instead of rewriting `fingerprints.bsfp` on every layer.

### Lists

Five lists come from the accounts: the token accounts of an owner, those of a delegate, the accounts of a program, the token accounts of a coin with the largest amount first, and the accounts of a program with an address at a fixed place.

- The same form: sorted files in 64 parts (`idx_f<family>_s<shard>_g<gen>.bsix`), and a log of changes (`idx_log_<seg>.bin`) that is merged in when a list is read.
- **Incremental log shortening (`pkg/index/compaction.blood`, `pkg/index/fold.blood`):** The index delta log rotates into 64 MiB sealed segments (`idx_log_<seg>.bin`). Each sealed segment tracks the highest `frame_seq` it wrote to each of the 320 `(family, shard)` pairs (including companion mint-owner `SetAuthority` ops). Whenever every shard touched by a sealed segment has been folded with `compacted_seq >= shard_max_seq` (preserving monotonic `max_seq`), that sealed segment (and its paired `idx_olog_<seg>.bin`) is immediately removed from `index.desc` and deleted on disk — even under continuous live writes. Old binaries open the resulting `index.desc` cleanly.
- **Size-weighted folding & giant-shard protection:** Normal folding weights dirty entries per MB of shard file size and skips large shards with tiny changes. Under sealed delta-log pressure (>= 3 GiB / 48 segments), non-giant shards (< 1 GiB) pinning the oldest sealed segment fold first so giant shards such as the 7.2 GB SPL Token Program shard fold last and retire an entire batch of sealed segments in a single write. Compaction progress persists in optional `indexes/compact_state.bin` (not listed in `index.desc`).
- **An entry does not have the 32 bytes of the account, but the first 8.** Whoever reads the list looks at the account anyway. If two accounts begin alike, or an entry is out of date, the account itself shows that it does not belong. An entry too many does no harm, a missing one does.
- **The list by coin also keeps the 32-byte owner beside the amount, in optional companion files:** each mint shard `idx_f3_s<shard>_g<gen>.bsix` carries a paired `idx_f3o_s<shard>_g<gen>.bsio` (magic `BSO1`, 52-byte entries `[amount, prefix8, owner, count]` in 16 KB LZ4 pages, binding the paired `.bsix`'s length, checksum and frame watermark in its header), each delta log segment carries a paired `idx_olog_<seg>.bin` (magic `BSOL`, 88-byte mint-owner ops whose frame header binds `(frame_seq, slot, bsil_crc32c)` of the matching `idx_log` frame so `SetAuthority` owner changes are tracked even when mint and amount stay the same), and an optional `idx_mown.state` file (magic `BSOS`, CRC32C-checked, outside `index.desc`) binds the exact `index.desc` checksum and persists the 64-bit mask of shards awaiting backfill.
  - Counting holders of a coin aggregates every holder's balance straight from the mint list without reading any token accounts, falling back to reading token accounts only for un-folded shards without a `.bsio` companion, for Token-2022 mints with unharvested account fees (`sum + mint_fees < supply`), or for classifying the top unknown off-curve owners (pools and locks).
  - `getProgramAccounts` filtered by mint + owner (or amount) pre-filters candidates inside the mint list before reading non-matching token accounts from disk; `getTokenLargestAccounts` scans tied-amount bands in the list and resolves only the top highest-prefix accounts.
  - Because `index.desc`, `.bsix` v2 and `idx_log` v1 stay unchanged, an older binary opens a store written or folded by the new one cleanly. If an older binary advances any shard or log frame (including a `SetAuthority` with no family-3 ops that retires `idx_log`), `idx_mown.state` no longer matches `index.desc` on reopen; the new binary marks affected shards incomplete (persisted in `idx_mown.state` across restarts), falls back to reading token accounts for them, and upgrades each back to a paired `.bsio` automatically on the next off-lock fold.
- The accounts of the token programs are not told without a filter: that would be about 750 million.

### Exact state persistence

`exact_state.bin` (`EXS1`) grows to 150–250 MiB on mainnet. Instead of rewriting the full file on every layer, the live layer worker writes a full `EXS1` checkpoint every 15 layers (and unconditionally on base changes, doubt changes, small stores <= 4 MiB, and clean shutdown) and appends compact LZ4-compressed `EXD1` diffs (`exact_state.delta`) on intermediate same-base layers (`pkg/tap/exact_delta.blood`). Startup loads `exact_state.bin`, replays any valid chained `EXD1` frames, and automatically removes stale deltas or truncates partial tails so rollback-then-upgrade cycles or crashes before unlink can never poison subsequent deltas. Clean shutdown always writes a full `EXS1` `exact_state.bin` and durably removes `exact_state.delta`; shut down cleanly before rolling back to an older binary so `exact_state.bin` is fully materialized on disk.

### How a layer goes in

1. Read the archive as it comes in, and keep the accounts whose value is another one. For that a fingerprint of 64 bits of each account of the last layer is kept in memory, with a random seed. One broken record refuses the layer.
2. Judge the accounts that are *not* listed (`pkg/tap/exact.blood`): unchanged, closed, or in doubt.
3. Read the old values of the changed accounts and prove the result with the sum (below) before anybody sees it.
4. Append the rows to the log, sync, write the small file that describes the store under another name, sync, rename, sync the folder.
5. Write the changes of the lists.
6. Show all of it: swap one pointer. From then on all accounts have their value at S at the same moment.

**Reading stays consistent** because a reader takes the pointer once and keeps what it leads to until it is done. Nothing it can see is ever overwritten, and a file is only deleted when no view names it any more.

**A stop at any moment** leaves the old description or the new one. What the log has behind the end that the description names is cut off. So there is never half a layer.

### The sum proves every layer

Each validator keeps a sum over all accounts in its bank (SIMD-0215): 1,024 numbers of 16 bits, and each account counts with 2,048 bytes that BLAKE3 makes of its lamports, data, executable flag, owner and key. A changed account is taken out with its old value and put in with the new one. **Every incremental snapshot has the sum of its slot over all accounts, not only over those it lists.** So:

    sum(X) - old values of the changed accounts + new values = sum(S), or something is wrong

It proves after every single layer that all accounts are right: none wrong, none missing, none too many. It also finds faults of the store that no comparison finds. It does not prove the lists or the history.

It can only be held against the chain's while every account is known. If some are in doubt after a change of the base, they are refused to everybody. The database asks the full replay first (requiring `bankHashVerified: true` and letting truncated accounts over 512 KB fall through), then the engine or a second server beside this one. When none of them can settle the doubts, a background worker streams the validator's full snapshot straight through memory without writing the archive to disk, paced at most 64 MB/s, resuming mid-stream disconnects with HTTP `Range` into the same live zstd and tar decoder state, and keeping only the accounts still in doubt while incremental layers keep applying concurrently. Picked accounts are accepted only after the whole archive verifies cleanly (manifest slot, lamport capitalization, double-zero tar EOF, zstd frame end) and the sum over all accounts matches the chain's again; if a lying validator alters even one account, the sum rejects it, the peer is penalized, and the next peer is tried.

## 5. Loading

Never read the store while loading. One thread unpacks (the archive is one zstd stream, that cannot be shared), others cut the records out and spread them over parts by the first bits of the key; then each part is sorted and written. The sum over everything has to be the one that the snapshot names, otherwise the load is refused. The finished files are put in place in one step.

An old account that the full snapshot does not have is closed. So a full snapshot never goes over old rows, always into empty files.

## 6. History: blocks are packed as a whole

A **volume** is 100,000 slots, about six hours. It goes as a whole when the disk needs room: deleting row by row would write everything anew. In a volume a slot is a number of 4 bytes, counted from the first one.

| part | what is in it |
|---|---|
| heads | blockhash, parent, time, count, the place in the block of each stored transaction |
| names | the signatures, not compressed (they cannot be) |
| bodies | all other bytes of the block's transactions, packed with zstd as a whole |
| signatures | first 8 bytes of the signature, slot, rank |
| lists | address, slot (newest first), ranks of the transactions that name it |
| effects | what the transactions did, packed in groups; kept for the newest 8 volumes only |
| tables | the last content of lookup tables that were closed |

- Before packing, the signature is taken out of each transaction and put into names. The newest blocks are kept unpacked: people read many transactions of the same block.
- Votes are left out, nobody asks for them. But each stored transaction keeps its place in the block, because results are told by place.
- Heads, names and bodies come in order: they are appended, never merged. Signatures and lists come in any order: those of the newest blocks stay in memory and are written out sorted.
- Two transactions of a volume can begin with the same 8 bytes: the whole signature is compared. The same transaction can be in two blocks if the chain left one behind: the one in the chain counts.
- A block can come again, or another one for the same slot. Each block at a slot has another number, which stands in the entries of the lists too, so that those of the first block do not count any more.
- Results and what the transactions did come later, missed blocks at any time. They have files of their own, a packed block is not written again for them.
- A lookup table can be closed, and then nobody can tell any more which accounts an old transaction named. So the last content of closed tables is kept as long as the blocks before the closing.
- `getSignaturesForAddress` may not have a gap that nobody notices. If a volume is missing, nothing older than it is told either, and the log says so.

The volume is written first, then the row of the chain that says that the block is there. A chain row without a block counts as a hole, and the block is fetched again.

### Summary rows that outlive their blocks

When a full volume is dropped to make room, one compact summary row per non-vote transaction stays behind in `<history_dir>/summaries/vol_<from>.bsum`. Keeping summary files in their own optional folder leaves `meta.*.bin`, `chain_delta.log`, `history.desc`, and `vol.desc` unchanged so existing stores open as-is and older binaries continue to open the store cleanly.

- **When built:** As soon as a volume fills (becomes immutable), a single dedicated low-priority background thread (`summary-worker`, at most one core, yielding between 32-block chunks) reads the full volume and its effects off `hist_lock`, resolves live and closed lookup tables, writes `vol_<from>.bsum.tmp`, fsyncs, renames atomically, and fsyncs the folder. Pre-existing full volumes on disk at startup are picked up automatically.
- **Drop safety:** Full volumes and their effects are never dropped before their summary file is safely persisted and fsynced on disk.
- **Format (`BSUM` v1, measured 87.21 bytes/tx across 50 consecutive finalized mainnet blocks / 15,080 non-vote transactions including every index, Bloom filter, table, and CRC; 96.01 bytes/tx even when split into tiny 5-block volumes):**
  - Full 64-byte signatures in 256-row pages, plus a sorted 4-byte-prefix index (`sig_idx`, delta-varint coded) and a 10-bit/key signature Bloom filter -> 0 disk reads on non-matching volumes, 1-2 reads on hits.
  - Sorted 32-byte address table (payers and counterparties), sorted 32-byte mint table, and zstd-compressed exact error string table (preserving the exact `err` JSON from `getTransaction`).
  - Columnar 512-row zstd blocks carrying delta-coded slots, places, block times, interned payer/other/mint/err IDs, lamports, token amounts, fees, canonical kind tags, and explicit unknown flags (Rule 3: missing balance effects or execution results stay unknown rather than zero or guessed).
  - Address postings per interned address ID (newest-first delta-varint + zstd, split into 512-row chunks for hot addresses) plus an address Bloom filter.
  - Every page, section, and footer carries a CRC32C checksum; truncated, corrupt, or orphan `.tmp` files are rejected or cleaned up on open without damaging full history.
- **Retention priority:** Whole history volumes always drop first (`HISTORY_FREE_GB`). Summary volumes drop last, oldest first, only when total summary bytes exceed `SUMMARY_MOST_GB` (default `600`).

### Restart state and fast boot

Three optional, CRC32C-checksummed sidecar files in `STATE_DIR` keep a restart fast and prevent losing unjudged execution results across stops. Every file is written atomically (`write` -> `fsync` -> `rename` -> dir `fsync`), strictly bounded on read, and completely optional: missing, truncated, or corrupted files fall back cleanly to on-disk history, and older binaries ignore them without error.

| file | magic / version | what is in it |
|---|---|---|
| `waiting_frames.bin` | `BEWF` v1 | Buffered `EngineWaitingFrames` (zstd `BRES` frames, `last_judged_exact`, retraction ranges, emitted-certain slots, and engine fault flags), written on graceful shutdown, window close, and periodic checkpoints. On startup, every frame is decompressed and checked against `HistoryStore`'s canonical blockhash at that slot; frames from abandoned forks, older than the active anchor, retracted, or corrupt are dropped. |
| `judge_prev.bin` | `BJPR` v1 (zstd) | Up to 3 unjudged previous-layer undo diffs (`PrevLayerDiff`: pre-layer `tap.Stand` balances/token purses for changed and closed accounts, mint decimals, changed/closed lookup tables, rent sysvar, and doubt set). Restores the pre-layer account view as an overlay on top of the committed `AccountStore` so stopping mid-window or right after a layer still proves all buffered pre-restart blocks with zero lost balances. Pruned automatically as each window closes. |
| `boot_checkpoint.bin` | `BBC1` v1 (zstd) | Dictionary-coded post-`exact_slot` `ExactState` block summaries (written keys, open lookup-table blocks, appended table entries) and `FeeOracle` samples. Validated block-by-block against `HistoryStore`'s canonical blockhashes and parents on boot, with incremental tail replay for any blocks added after the checkpoint and a multi-threaded cached-ALT, no-`names.bin` fallback when absent or corrupt. |

At startup, `AccountStore`, `IndexStore`, `HistoryStore`, and `state_meta.bin` / `exact_state.bin` open concurrently; sealed account change-log segments are verified and replayed in a single sequential pass; recent block summaries are seeded directly from `HistoryStore`'s in-memory chain table without disk I/O; and `ExactState` tracks `chain_newest` in O(1).

## 7. The tap

The node hands out one stream of frames, over shared memory (a ring that only holds the last seconds) or HTTP. Four bytes `BTAP`, four bytes length, then the type, then the content, all numbers little-endian.

| type | content |
|---|---|
| 1 block | slot, parent slot, time, blockhash, count, then each transaction with its length, as it was on the wire, in the order of the block, votes included |
| 2 early slot | a slot has begun: slot, parent |
| 3 early batch | transactions of a part of a block that is not complete yet |
| 4 early entries | the same as entries, with the times when the first shred came and when the part was complete |
| 5 abort | the slot that was announced will not come this way |
| 6 proof | leader, bank hash, block id, and the root and the leader's signature of each part of the block |
| 7 shreds | hashes of the data shreds, from which a proof for one transaction can be made |

- **A block carries no values, no fees, no logs, and not whether a transaction failed.** Account values are never derived from it.
- What it does tell: which accounts could have been written. That is stored with the block, in the same write. For a transaction with lookup tables this needs the table as it was at that slot. If the table is not known, the block has "unknown accounts" and C stops there.
- **Not everything that changes is named by a transaction.** The runtime itself writes vote accounts, sysvars, the accounts of leaders that get fees, and at the start of an epoch stake accounts and vote accounts.
- Blocks can come late, twice, or for a slot that the chain leaves behind. The parent says what belongs together. The reader never waits for the disk.

## 8. Traps

**The slot in the name of an account file is not the slot of the change.** Some validators make it up or count it down. It only orders the versions inside one archive: the highest wins, then the later record. Between archives the later archive is right.

**A layer lists accounts that did not change**, and some that were closed long ago. Values are compared. And an account that is not listed did not necessarily stay as it was: one that was opened after the base and closed again is not listed. Everything that the last layer with the same base listed and the new one does not is closed now.

**Validators have different bases.** One base is followed. A layer with another base leaves accounts in doubt. When a validator makes a new full snapshot, one more of its layers ends exactly at that slot: this link leads from the old base to the new one without a doubt. It is there for some minutes only, so it is fetched as soon as it appears.

**Every 100,000 blocks nobody has a link,** because all validators make their full snapshot at the same block. 40,000 to 54,000 accounts were written in the last slots before it, and the first layer on it does not say so. Which block it will be is known beforehand, for validators go by its height. 24 blocks later the full replay is asked first, then the engine, what those accounts hold. An account that is written again before that first layer ends is listed in it, so the answer still stands when the layer comes, and the sum over all accounts proves it. If replay and engine are away or leave truncated accounts unsettled, the database streams that full snapshot directly from a validator in memory (`<= 64 MB/s`, zero disk writes, flat memory, HTTP `Range` resume keeping live zstd/tar state, switching peers cleanly if a peer refuses `Range` or lies) while live layers keep running, drops any account written by a newer layer from the wanted set immediately (aborting early if none remain), and settles the rest only if the sum over all accounts matches the chain's.

**Some hosts hand out made-up snapshots.** We found three, with plausible sizes. The hash in the file name has to fit the sum inside, the slot a block of the own chain, and the sum the accounts. Nothing vouches for the status cache: one validator has to tell the same as the engine, or two different ones the same. Some write caches without errors or without signatures, and a transaction that a cache does not name is unknown, not successful.

**A stop in the middle.** Order of writing: data, sync, description, sync, rename, sync of the folder. After a power failure the end of a file can be missing although a later file is there. So every record has a checksum, and the start looks.

**A full disk.** The history gives way, never the accounts. What counts are the bytes that an ordinary user may still write, not the free ones. A copy made of hard links keeps the files of a deleted volume: then deleting frees nothing, and whoever goes on deleting loses everything for nothing. The number of links is looked at first.

**One file that is gone.** Every file has its length and a checksum in the description, and the service starts without a damaged volume of history.

**One lock for everything.** Nothing that is done for each block, each transaction, each layer or each question may hold a lock for long, or take longer the longer the program runs. Nearly every pause that we have found came from that.

**An answer made of two moments.** 100 accounts in one question have to be from one slot. That goes wrong as soon as somebody takes the pointer twice.

**Large replies and small limits.** A block can have 5 MB, a wallet 100,000 token accounts, an account 10 MB of data.

## 9. How it was tested

It ran beside the program before it, with the same node, on its own files, and both got the same questions. Where they differed the chain was the judge, never somebody else's service.

1. **All accounts:** the sum of section 4 fits after every layer, and a pass over all stored accounts gives the same sum.
2. **The lists:** made again from the accounts and compared, and asked of both programs for the same slot.
3. **The history:** whole blocks, every transaction of them, and the lists of busy and quiet addresses with every kind of page.
4. **While a layer goes in:** questions without a pause, over stops and starts.
5. **Faults**, with a small store and a second, simple one in memory that says what must come out: a stop at any moment, files cut at any length, bits turned over, a disk that is full in the middle of a write, a volume that is gone ([`pkg/breakers`](../pkg/breakers)). After each start the store has to be exactly at a slot that it once had, or say what is missing. It must never answer wrongly.

## 10. Old blocks

The history above begins where the database began. What was before stands in the [public archive of all blocks](https://docs.old-faithful.net), a file of 300 to 750 GB for an epoch, without lists. `pkg/old` is a program of its own. `blood-old read` turns the pieces of such a file into *parts*, and `blood-old serve` answers from them, the RPC's methods for old transactions and the same pages. `HISTORY_OLDER_URL` leads the database there.

A part has 4,000 slots, about 14 minutes, and lies in one file that never changes:

| | |
|---|---|
| Groups | Eight blocks each. A transaction does not lie there as it came. It is taken apart into 21 rows, all fees in one, all program data in another, and the rows of a group are packed together, each with what looks like it. An address is a number there |
| Blocks | Slot, parent, time, height, blockhash, and the first of its transactions |
| Signatures | One after the other, and beside them the first five bytes of each, sorted, so that a guess finds the place in one or two steps |
| Errors and memos | By transaction, so that a list needs no group |
| Addresses | Each of them once, and the numbers of its transactions as differences, or a bit for every transaction where it is in more than an eighth of them |

Nothing is believed. Every signature is verified while a part is written, and each group is opened again: the bytes of every transaction and everything it did must be what went in. Whatever cannot be taken apart and put together again is kept whole. A file gets its name when it is complete, and its head has its own sum.

A list runs from the database into the parts and ends where a part is missing: it never skips days without saying so.

**Our own days** become parts too. `blood-old keep` asks the database for one block after the other, writes it, and tells it again out of what it has written: the two answers must be the same, word for word, otherwise the part is refused. A transaction needs 330 to 380 bytes there, with its signature and every list it stands in, and 1,280 in the database. So the database has only the last days in its fast form, and with `HISTORY_KEPT_URL` it deletes a volume only after asking `GET /old/has?from=<slot>&to=<slot>`, which says yes when every part of it stands there to its last byte.
