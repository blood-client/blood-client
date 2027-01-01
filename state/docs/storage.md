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
- The change log grows by about 1.4 GB an hour. Folding it into the sorted files writes far more than that, about 4 TB a day, and that is more than we like: it is what we work on next.

## 4. Accounts

### Base and changes

**The base** is one sorted file for each of 1,024 parts of the key space (the first 10 bits of the key), written by the load. It is never changed in place.

- A small table in memory has the first 8 bytes of the first key of every page of about 16 KB, and leads to the right one. Every read is one read of the disk. There is nothing to look up in several levels.
- A row: key, lamports, owner, executable, rent epoch, data. It does not have the slot of the file that it came from (section 8).
- Pages are packed with LZ4 and have a checksum, and the file has one over its table.

**The changes** are what layers have brought since the base was written: a log of files of 1 GB, only appended to, and a table in memory from the key to the place of its newest version. A closed account has an entry that says so.

In the background one part of the base after the other is written anew together with its changes, and its entries leave the table. That is the only merging there is: one file at a time, no levels, and nobody waits for it.

### Lists

Five lists come from the accounts: the token accounts of an owner, those of a delegate, the accounts of a program, the token accounts of a coin with the largest amount first, and the accounts of a program with an address at a fixed place.

- The same form: sorted files in 64 parts, and a log of changes that is merged in when a list is read.
- **An entry does not have the 32 bytes of the account, but the first 8.** Whoever reads the list looks at the account anyway. If two accounts begin alike, or an entry is out of date, the account itself shows that it does not belong. An entry too many does no harm, a missing one does.
- The accounts of the token programs are not told without a filter: that would be about 750 million.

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

It can only be held against the chain's while every account is known. If some are in doubt after a change of the base, they are refused to everybody, and the engine or a second server beside this one is asked what they have. They are taken only if the sum with them is the chain's.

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

**Every 100,000 blocks nobody has a link,** because all validators make their full snapshot at the same block. 40,000 to 54,000 accounts were written in the last slots before it, and the first layer on it does not say so. Which block it will be is known beforehand, for validators go by its height. 24 blocks later the engine is asked what those accounts hold. An account that is written again before that first layer ends is listed in it, so the answer still stands when the layer comes, and the sum over all accounts proves it.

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
