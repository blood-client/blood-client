# The engine

This folder is one package, written in Blood: a virtual machine for Solana programs, the engine behind the prices on top of it, a JIT, and the full replay. The [README](../README.md#the-virtual-machine) of the repository tells about the first three. [`conformance/`](conformance/README.md) holds the virtual machine against Firedancer's test vectors, [`sbpf-suite/`](sbpf-suite/README.md) the JIT against Solana's own suite.

```sh
bash svm/blood.sh check      # does everything fit together
bash svm/blood.sh test       # every test
bash svm/blood.sh build      # puts the program at ~/.cache/blood-svm/runtime/bin/svm
```

It needs Blood 0.0.28 and `rsync`. `SVM_WORK` names another folder to build in.

## Every block in full

The engine behind the prices, `svm live`, begins without most of the accounts. If one is missing, it says that it is in doubt about a transaction, and it has no bank hash. The full replay does not put up with doubt. It starts from an incremental snapshot of a validator and runs every block behind it: all transactions, and also what a block changes without one, like the fees of its leader, the clock, the rewards for votes and the change of the epoch.

Out of that comes the bank hash, which stands for all accounts of Solana at the end of the block. The leader writes his into the block's footer, and ours has to be the same. The replay need not hold all accounts for it: the sum over them is in the snapshot, and every block changes it by the accounts that it writes. At the first block with another hash the run ends.

### Over a recorded stretch

```sh
svm full-replay CASE
```

`CASE` is a folder with these files:

| File | What is in it |
| --- | --- |
| `from.tar.zst` | The incremental snapshot to start from |
| `accounts.bin` | The accounts that the blocks name and that are not in the snapshot |
| `blocks.bin` | The blocks |
| `case.json` | The first slot and the last one |
| `to.tar.zst` | A later snapshot. It need not be there. With it the replay can name the first account that is wrong |

It prints a line for every block, and ends with 0 only if every hash was the chain's. There is no case in this repository, for one is several gigabytes large. `read_accounts_bin` and `read_blocks_bin` in [`full_replay.blood`](full_replay.blood) say how the two `.bin` files are built.

### Beside a node

```sh
svm full-replay-live DIR RING DOOR PORT
```

| | |
| --- | --- |
| `DIR` | The folder in which the incremental snapshots of a validator arrive, under the names that validators give them |
| `RING` | The file through which the node hands on its blocks, the same as in the node's `BTAP_SHM_PATH` |
| `DOOR` | The address of the state server ([`state/`](../state)). It has to run on the same computer |
| `PORT` | Where the replay answers, on 127.0.0.1 only |

It begins with the newest snapshot from which on it has every block, catches up with the chain and goes on with every block that the node has checked. If a hash is another one than the chain's, it prints both and waits for the next snapshot. The accounts that are not the same there go to `DIR/differs-<slot>.txt`, and it begins again from a new snapshot. What the block itself had changed, before and after, is in `DIR/dirty-<slot>.txt`. It also begins again if a block is missing, or if the state server cannot say for sure what an account holds.

| Question | Answer |
| --- | --- |
| `GET /replay/state` | How many blocks in a row had the chain's hash (`inARow`), the last difference, and why it has begun again |
| `GET /replay/blocks/<slot>` | The accounts that a block has changed, and its rewards |
| `POST /replay/accounts` | Accounts as they are after the newest block that it has run |
| `POST /replay/rewards/<epoch>` | What an epoch has paid |
| `GET /market/results/<slot>`, `POST /market/rpc/accounts` | Results and accounts in the form that the engine behind the prices has for them, so that one can stand in for the other. The results are version 2: the accounts of a transaction stand in Solana's order |

| Setting | Default | |
| --- | --- | --- |
| `REPLAY_WORKERS` | 16 | Threads that run transactions |
| `REPLAY_EVICT_SECS` | 600 | An account that no block has named for so many seconds may go. If one names it later, it is asked for again |
| `REPLAY_MAX_MEMORY_MB` | 16384 | If the accounts take more than this, those go first that have waited longest, also before their time |
| `REPLAY_BACC_MAX_MB` | 2048 | Memory for the changed accounts of the last blocks |

`svm full-replay-stand-in CASE DIR RING PORT` plays the node and the state server out of a recorded case, to try the live run without either. Two of the tests read recorded data. They look for it in the folder that `REPLAY_CASES` names, and without that they have nothing to do.

### What it does not do

- It does not vote.
- It does not check the signatures of transactions. The node has done that before it hands a block on.
- It does not hold every account. One that it has not met yet it reads from the state server, and that has it from the validators' snapshots.
- Prices do not come from it yet. The state server asks it for accounts that the last blocks have written, and for the results of transactions while the engine is away (`REPLAY_URL`).

### Where to begin reading

| File | What it does |
| --- | --- |
| [`full_replay.blood`](full_replay.blood) | One block from its first transaction to the bank hash, and the run over a recorded case |
| [`live_replay.blood`](live_replay.blood) | The run beside a node. `live_ring.blood` reads the blocks, `live_door.blood` asks the state server, `live_start.blood` finds the snapshot to begin with, `live_memory.blood` keeps the memory in bounds, and `live_blocks.blood`, `live_results.blood` and `live_rewards.blood` answer |
| [`manifest.blood`](manifest.blood) | Reads a validator's snapshot |
| [`load.blood`](load.blood) | Loads the accounts of a transaction, takes its fee and runs it as Solana does |
| [`sealevel.blood`](sealevel.blood) | Runs those transactions side by side that do not get in each other's way |
| [`footer.blood`](footer.blood), [`vote_reward.blood`](vote_reward.blood) | What the end of a block changes: the clock, the fees, the rewards for votes |
| [`epoch_change.blood`](epoch_change.blood), [`epoch_rewards.blood`](epoch_rewards.blood), [`epoch_parts.blood`](epoch_parts.blood) | The change of the epoch: features, stakes, inflation, and how the rewards are paid |
| [`vote.blood`](vote.blood), [`loader.blood`](loader.blood), [`zk_elgamal.blood`](zk_elgamal.blood) | Programs that are part of Solana itself: votes, the loaders, and the proofs about encrypted amounts |
