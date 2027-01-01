# The database

Every account of Solana, the blocks and transactions of the last days, and the servers that answer from them: JSON-RPC, WebSocket, Yellowstone gRPC and ShredStream. It is written in Blood and needs nothing but Blood's standard library. The store, zstd, the hashes, HTTP/2 and the signatures are all in this folder.

It answers our RPC, https://node.bloodclient.app/state/rpc, and the site, the screener and the engine ask it as well.

## How it knows that it is right

1. **Everything, once.** `blood-state fastload` reads a full snapshot, the archive with all accounts that validators hand out to each other, and writes 1.25 billion accounts into 1,024 files, sorted by address.
2. **What has changed, about once a minute.** The newest incremental snapshot of a validator goes on top. Solana keeps one sum over all of its accounts, and every snapshot names it. The database keeps the same sum by itself and compares the two. If they are equal, every single account is right, not just those that came with the update. If they are not, the update is refused.
3. **Which accounts are still the same.** A block brings transactions and not what they did. So the database notes which accounts each block could have written. All others still have the value of the last update. For the noted ones it asks the [full replay](../svm), which has run every transaction of the block and come to the chain's own bank hash, and the engine for what the replay does not have. It tells their word only if they are sure.
4. **How a transaction ended.** The full replay runs every block itself and holds its result against the chain's own hash. What it tells a fraction of a second after the block is settled, and a validator still checks it afterwards. While it is away, the engine tells the results: that is `processed`, and `confirmed` as soon as a validator has told the same.

An account that is not known for sure is refused with the error `-32016`. It is never told as a guess, and never as `null`: that would say that it does not exist.

Validators sometimes change the full snapshot that their updates build on, and then an account can have changed in between without standing in any file. The database notices it, refuses these accounts, and asks the full replay first (requiring a verified bank hash and falling through on truncated large accounts), then the engine or a second server beside it. When none of them can settle the doubts, it streams the validator's full snapshot directly in memory—never writing the archive to disk, paced at most 64 MB/s, resuming broken connections with HTTP `Range` into the same live zstd/tar decoder state—while normal updates keep running concurrently, picking only the accounts still in doubt. It takes them only if the sum over all accounts is the chain's again.

## Numbers

Measured on 31 December 2026 and 1 January 2027, on one server with 16 cores and two NVMe disks that also runs the node, the engine and the full replay:

| | |
| --- | --- |
| Accounts | 1,251,527,520 in 168 GB, and the lists made from them (by owner, program, coin) in 41 GB |
| Loading a full snapshot of 137 GB | 28 minutes |
| From its start to the first answer | under 10 seconds with restart checkpoints (down from ~32 seconds; buffered engine results and previous-layer proof state survive stops without loss) |
| A usual update, from the first byte to the moment when it is shown | 6 to 10 seconds |
| From a block to how its transactions ended, by the engine's word | 0.14 seconds in the middle |
| History | about 280 GB a day, the newest days stay |

## What is in here

| Folder | |
| --- | --- |
| [`app/`](app) | The program: its threads, the routes, the settings, and everything that runs beside the answers: fetching updates, asking the engine, judging results |
| [`pkg/accounts`](pkg/accounts) | The accounts: sorted files, a log of what has changed, and the running sum |
| [`pkg/index`](pkg/index) | The lists: by owner, by delegate, by program, by coin, and by an address inside an account |
| [`pkg/history`](pkg/history) | Blocks, transactions and the lists of an address, in volumes of 100,000 slots |
| [`pkg/old`](pkg/old) | Blocks from before the first own one: a program of its own that reads them out of the public archive, makes them small, and answers for them |
| [`pkg/snapshot`](pkg/snapshot), [`pkg/bank`](pkg/bank) | Reading a validator's snapshots, and the facts about the chain in them |
| [`pkg/tap`](pkg/tap) | Blocks from the node, the slot at which an account is exact, and the check of what the engine says |
| [`pkg/rpc-accounts`](pkg/rpc-accounts), [`pkg/rpc-chain`](pkg/rpc-chain), [`pkg/send`](pkg/send) | The methods of the RPC |
| [`pkg/streams`](pkg/streams) | WebSocket and gRPC |
| [`pkg/proof`](pkg/proof), [`pkg/compressed`](pkg/compressed) | Proofs, and compressed accounts |
| [`pkg/leaders`](pkg/leaders) | Whose turn it is to make a block |
| [`pkg/codec`](pkg/codec), [`pkg/hash`](pkg/hash), [`pkg/pack`](pkg/pack), [`pkg/http`](pkg/http), [`pkg/loop`](pkg/loop), [`pkg/safe`](pkg/safe) | Formats, hashes and signatures, zstd, LZ4, bzip2 and tar, HTTP, threads, and writing that survives a power cut |
| [`pkg/breakers`](pkg/breakers) | Attacks on all of the above: made-up snapshots, cut files, turned bits, a full disk, a hundred thousand subscriptions |

[docs/storage.md](docs/storage.md) explains how it stores things and why, [docs/rpc.md](docs/rpc.md) has the rules that its answers follow. Comments in the code name their sections.

## Run it

You need Linux on x86-64, [Blood 0.0.28](../README.md#run-it) and a node that is running ([`node/`](../node)). The store lay in 197 GB after the load. The archive has 137 GB more, and the load writes temporary files beside it.

```sh
bash state/blood.sh build      # says where the program is
bash state/blood.sh test

blood-state fastload --file snapshot-<slot>-<hash>.tar.zst --out /data/db
STATE_DIR=/data/db SNAPSHOT_AUTO=1 SNAPSHOT_PEERS=<host:port>,<host:port> NODE_URL=http://127.0.0.1:8080 BTAP_SHM_PATH=/dev/shm/btap.ring blood-state serve
```

Three tests ask the system how much an ordinary user may still write, and fail when root runs them.

| Setting | |
| --- | --- |
| `STATE_DIR` | The folder of the store |
| `STATE_HOST`, `STATE_PORT`, `STATE_UNIX_SOCKET` | Where RPC and WebSocket answer. `127.0.0.1:8090` unless set |
| `STATE_GRPC_ADDR`, `STATE_GRPC_UNIX_SOCKET`, `SHREDSTREAM_BIND` | The same for gRPC and ShredStream |
| `NODE_URL`, `BTAP_SHM_PATH` | The node, and the memory that it shares its blocks through |
| `REPLAY_URL` | The door of the full replay beside it (`svm full-replay-live`), if one runs. Accounts that the last blocks have written come from there, proven by the bank hash of the block, the results of transactions while the engine is away, and epoch rewards for `getInflationReward` (`POST /replay/rewards/<epoch>`) |
| `SNAPSHOT_AUTO`, `SNAPSHOT_PEERS`, `SNAPSHOT_LAYER_DIR` | Whether it fetches updates by itself, from which validators, and into which folder |
| `HISTORY_FREE_GB` | So much of the disk stays free. When there is less, the oldest full volume goes. 200 unless set |
| `SUMMARY_MOST_GB` | Cap on compact transaction summary rows kept after full volumes drop. Oldest summary volumes drop when exceeded. 600 unless set |
| `HISTORY_OLDER_URL` | Who is asked for blocks from before this one began: `blood-old serve`, or a second server of this kind |
| `FULL_PICK_MAX_BPS` | How many bytes a second a validator's whole snapshot may take when accounts stay in doubt although the replay and the engine were asked. 64,000,000 unless set, 0 for never |
| `MINT_OWNER_BACKFILL` | 0 leaves out the files with the owners of a coin's accounts, which make the first question for its holders three times faster. They are made once, 64 of them, about two minutes each with 12 billion bytes of lists |
| `HISTORY_KEPT_URL` | Who keeps every block in its small form (`blood-old serve`). With it nothing is lost when the disk is short: a volume goes only when that one says it has the whole of it, and no summaries are written. Without an answer everything stays |
| `BLOOD_RPC_RATE_LIMIT_RPS` | Questions a second for one address. 500 unless set |
| `BLOOD_PROOF_SIGNER_KEY_FILE` | The key that signs receipts for accounts |

[`app/config.blood`](app/config.blood) has all of them. A setting with a value that makes no sense stops the program at its start, and it says which one.

## What it does not do

- `getLargestAccounts` and `requestAirdrop` are not answered (`getInflationReward` is answered through `REPLAY_URL` and fails closed with `-32004` when replay or the requested epoch is unavailable).
- It does not bootstrap an empty store from scratch while serving (`blood-state fastload` builds the initial 1,024-shard base). Once running, it *does* read a validator's full snapshot itself as a flat-memory stream to settle accounts left in doubt across an unbridged base change.
- It keeps days, not years. Blocks from before it began are not here. Our RPC still answers those from before 31 December 2026, 18:01 UTC, from its predecessor.

That predecessor was a program in Rust on top of RocksDB, and stood in this folder. Where a comment names a file like `state/src/tap.rs`, a rule or a format comes from there. This repository's history has it.
