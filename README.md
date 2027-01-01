<p align="center">
  <img src="docs/images/banner.png" alt="Blood Client" width="100%">
</p>

<p align="center">
  <a href="https://bloodclient.app/verify"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fbloodclient.app%2Fapi%2Flive&query=%24.passed&label=blocks%20verified&color=d3202b&labelColor=111111" alt="Blocks verified since the node's last start"></a>
  <a href="https://bloodclient.app/nodes"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fbloodclient.app%2Fapi%2Flive&query=%24.nodes&label=nodes%20seen&color=d3202b&labelColor=111111" alt="Solana nodes seen"></a>
  <img src="https://img.shields.io/badge/written%20in-Blood%200.0.28-d3202b?labelColor=111111" alt="Written in Blood 0.0.28">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-d3202b?labelColor=111111" alt="MIT license"></a>
</p>

<p align="center">
  <a href="https://bloodclient.app">Site</a> &nbsp;&nbsp;
  <a href="https://screener.bloodclient.app">Screener</a> &nbsp;&nbsp;
  <a href="https://bloodclient.app/explorer">Explorer</a> &nbsp;&nbsp;
  <a href="https://bloodclient.app/rpc">RPC</a> &nbsp;&nbsp;
  <a href="https://bloodclient.app/docs">Docs</a> &nbsp;&nbsp;
  <a href="https://bloodclient.app/roadmap">Roadmap</a>
</p>

# Blood Client

A Solana client written in [Blood](https://github.com/anomalyco/blood). It reads every block from the network itself and checks it, keeps the accounts, runs the transactions, and serves a site, a screener and an RPC from that. The node, the engine and the database, which read, check and run every block and keep every account, are Blood from the first line to the last.

No RPC provider, no indexer and no price API stands behind any of it. Blocks, accounts and prices come from Solana's own peer-to-peer network. Only the MEV Shield needs somebody else: Jito.

<p align="center">
  <a href="https://bloodclient.app/verify"><img src="docs/images/verify.gif" alt="Blocks as they come in, under a magnifying glass: a cell for every shred, and beside it the five steps of the check" width="100%"></a>
</p>

## Where everything comes from

![Solana's validators send shreds and signed records straight into our node. It repairs what is missing, checks it, and feeds the site and the screener.](docs/images/overview.png)

| What | Where it comes from |
| --- | --- |
| **Blocks** | The node joins gossip, takes in shreds over Turbine and asks other validators for the ones that are missing. It checks the Merkle proof and the leader's signature of every set of shreds, the chain of hashes, and the signature of every transaction. |
| **Accounts** | Snapshots that validators hand out: a full one, and about once a minute the newest incremental one on top of it. The blocks after that tell which accounts may have changed since. |
| **Coins** | Our engine takes those accounts and runs every transaction of every block on them, in a virtual machine of our own. Prices, candles and quotes are what comes out. |
| **Names and pictures** | The coin's own metadata. The picture and the description lie where the coin's creator has put them, and are fetched from there. |

### An account answer says for which slot it is right

Every account answer of the RPC carries a slot, `context.slot`. The value is exactly right at that slot:

- No block has written the account since the last snapshot: it is right up to the newest block that we have without a gap.
- A block has written it: our engine has run that block, and if it is sure of the account, `processed` and `confirmed` give the value after the newest block. Otherwise, and with `finalized`, the answer is the value of the last snapshot, with the slot of that snapshot.
- The last snapshot is more than 1,500 slots old, or we do not know the account yet: the answer is the error `-32016`. It is never a guess.

`minContextSlot` works as in every Solana RPC.

| Interface | Address |
| --- | --- |
| JSON-RPC | `https://node.bloodclient.app/state/rpc` |
| WebSocket | `wss://node.bloodclient.app/state/ws` |
| Yellowstone gRPC | `https://grpc.bloodclient.app:443` |
| ShredStream | `https://shreds.bloodclient.app:443` |

### Who holds a coin

`https://node.bloodclient.app/state/holders/<mint>` puts the token accounts of a coin together by owner, the largest first, and tells apart what lies in pools, in locks and at dead addresses. A lock says until when it holds, and whether somebody can end it before.

`complete` is true only if nobody is missing and all amounts together are the supply. If more than a million accounts hold some of the coin, the largest million are counted, and `missing` is what the others have. `limit` and `after` go through the list page by page, `owners` asks for up to 100 addresses.

## What works, and what does not yet

| Status | What |
| --- | --- |
| **Live** | Reading and checking every block, over Turbine and repair<br>The votes that make a block final. Our RPC calls it `finalized` one or two blocks later, and after 32 at the latest<br>Accounts from the validators' snapshots, each with the slot at which it is exact<br>Every transaction of every block, run by our own engine, and the prices of coins out of that<br>[Every block in full](#every-block-in-full), run by a second program beside all that, and its bank hash held against the chain's<br>Who holds a coin, with pools, locks and dead addresses told apart<br>Which wallets bought a coin together, each time with the transaction<br>JSON-RPC and WebSocket, Yellowstone gRPC, ShredStream<br>Signed transactions straight to the next leaders over QUIC<br>Proofs that your browser checks by itself: of blocks, of transactions, and of compressed accounts that were made since our node reads them<br>[Blood Studio](https://bloodclient.app/studio), which compiles Blood to a Solana program in a sandbox<br>The swap program, version 1, on mainnet |
| **Built and tested, not live** | [A JIT](#the-jit) for Solana programs, written in Blood<br>Version 2 of the swap program<br>Parallel execution of whole blocks in the engine |
| **Not yet** | Prices and RPC answers out of that second program, and with them a result for every transaction that needs nobody else's word<br>Compressed accounts that were made before our node read them<br>Voting<br>Starting a coin at the [launchpad](https://bloodclient.app/launchpad), whose door is still shut |

A block brings transactions, but not how they ended. Our engine runs every one of them, and a fraction of a second after the block the RPC answers by its word: the result, the fee, the balances before and after, the calls and the log. For `getSignatureStatuses` that is `processed`, and beside a transaction `blood.engine` says `balancesCheckedBetweenSlots: null`, because nobody else has confirmed it yet. The validators' snapshots tell the results about a minute later. Once one of them says the same as our engine, or two of them say the same, that counts. Whoever asks with `finalized` gets nothing before that. A transaction that our engine is not sure of has `meta: null` until then, and `getSignatureStatuses` answers `null`, as for one that is in no block; with `includeUnverified: true` it says that the transaction is in a block and that its outcome is not known.

The balances are held against the chain as well. Two snapshots about 200 slots apart say what every account had at both ends, and what the transactions in between took and gave has to lead from the one to the other. Where it does, `blood.engine` names the two slots, and that is so for more than 99 of 100 transactions. For the others the balances are empty from then on, and so are the calls, the log and the compute units, for which our engine alone vouches. What is not known is never shown as a success.

Transactions with a Jito tip also go to Jito's block engine, which is where validators take them from. The speed comparisons on [`/race`](https://bloodclient.app/race) and [`/rpc`](https://bloodclient.app/rpc) ask another RPC, the one you pick, from your browser and only when you press the button. Apart from that and the pictures of the coins, nothing here asks another service.

### Every block in full

The engine behind the prices holds only the accounts that blocks have named since it began, so it has no bank hash. A second program, in Blood as well, has one. It starts from a validator's snapshot, runs every block in full, with what a block changes without a transaction, and holds the bank hash that comes out against the chain's.

It has run beside the live chain since 31 December 2026. Its longest stretch so far is 169,018 blocks in a row without a difference. That one ended on 1 January at slot 488,383,855: one of the 684 accounts that this block touches was already wrong before it, a token account that the chain had closed long ago. The replay asks our database for the accounts it does not hold, and the older one in Rust, which answered that night, had missed this closing: it came 79 slots before all validators changed to a new full snapshot. The database in [`state/`](state) answers since then. It takes such a change only if the sum over all accounts comes out as the chain's.

An earlier stretch ended on 31 December at 10:27 UTC, when Solana went into epoch 1130 and our hash was another one than the chain's. Two faults were behind it: how the program counted the years of Solana's inflation, and what it told programs that ask for the stake of the epoch. Both are repaired, and it gets all 1,300 blocks right that we have recorded around that change. It has not been through a live one since.

Prices and RPC answers do not come from it yet. Its source is in `svm/`, and [svm/README.md](svm/README.md#every-block-in-full) says how to run it over recorded blocks or beside a node of your own, and what it does not do.

## What is in here

| Folder | Written in | |
| --- | --- | --- |
| [`node/`](node) | Blood | The node: gossip, Turbine, repair, every check of a block, and the way of a transaction to the leader. Nothing but Blood's standard library |
| [`svm/`](svm) | Blood | The virtual machine for Solana programs, on top of it the engine behind prices, candles and quotes, the JIT, and the program that runs every block in full |
| [`state/`](state) | Blood | The database: every account, the blocks and transactions of the last days, and the RPC, WebSocket and gRPC servers. Nothing but Blood's standard library here as well |
| [`web/`](web) | TypeScript, Next.js | The site and the screener |
| [`amm/`](amm) | Blood | The swap program on mainnet |
| [`propamm/`](propamm), [`blood-solana/`](blood-solana) | Blood | Demonstrations: a market maker program, and a library whose types refuse eight mistakes before a program is built |
| [`studio/`](studio) | Rust | The compiler behind [`/studio`](https://bloodclient.app/studio) |
| [`packages/verify/`](packages/verify) | TypeScript | Checks our proofs in a browser or in Node.js, without dependencies |
| [`edge/`](edge) | TypeScript | A Cloudflare worker that can stand in front of the RPC |

GitHub does not know `.blood` files yet, so its language bar shows every language but Blood.

## How a block gets in

![How a block gets in, in six steps. Shreds of 1,203 bytes come in from up to 400 nodes. 32 make a set, and pair by pair their hashes lead to one root. The leader signed that root. Each entry hashes the one before. Every signature of every transaction is checked. The next block names this one as its parent.](docs/images/block.png)

1. **Join.** The node asks one of Solana's entry points for its own address and the version of the network, and then gets to know the other nodes over gossip. Every record is signed, and every signature is checked.
2. **Collect.** Shreds arrive over Turbine. What is missing is rebuilt from the coding shreds or asked for at other nodes.
3. **Whose block.** The leader schedule follows from the stakes in a validator's snapshot. The leader's signature stands under every set of shreds.
4. **Check.** Merkle proofs, the chain of hashes, how the transactions are built, and the signature of every one.
5. **Hand on.** The checked block goes to the database and to the engine.

[docs/node.md](docs/node.md) goes through it byte by byte.

## Proofs

The RPC can prove a part of what it says, and [`packages/verify`](packages/verify) checks it on your side. It is one file to copy, and not on npm:

- **Blocks and blockhashes:** the shreds that end the block, with their Merkle path up to the signature of the slot's leader.
- **Transactions:** the shreds from the start of their entries on, so that you read the transaction at its place yourself. It shows that the transaction is in the block, not that it succeeded.
- **Compressed accounts of Light:** the data and the way from their leaf up to a root of the state tree. Its account on the chain has the same root.
- **Accounts:** a receipt with our signature. Solana has no short proof for a single account, so this one does not prove that the value is right. It proves that we said it, for that slot. The key is `5WyFkG44zGTj5GjZbAoiKuTcDvAjuLZ78Jgmay9sKvcm`.

The package refuses every signer that you have not named. Name the leader of the slot from a schedule that is not ours, and the roots of a tree from a node that is not ours, and you need not trust us. [`/verify-rpc`](https://bloodclient.app/verify-rpc) shows it at work.

## The virtual machine

Solana's two validator clients, Agave and Firedancer, both have to pass the [test vectors](https://github.com/firedancer-io/test-vectors) that Firedancer keeps for them. We run 64,768 of the 72,488: those for the loader, which puts a program's file together, for system calls, and for whole instructions, transactions and blocks. All of them agree with ours. For a system call that means the error, the result, the compute units that are left and the hash of every piece of memory, for a transaction its fee and every account that it has changed as well, and for a block the bank hash. One command fetches them from Firedancer's repository and runs them:

```sh
node svm/conformance/official.mjs
```

[svm/conformance](svm/conformance/README.md) says what exactly is compared, and what is not.

## The JIT

[`svm/jit.blood`](svm/jit.blood) compiles a Solana program to machine code for x86-64, and is itself written in Blood. Solana's own sBPF test suite, [anza-xyz/sbpf](https://github.com/anza-xyz/sbpf), passes with our JIT in the place of theirs: 435 of 435 tests. The 150 of them that run programs on the JIT ran 64,395 programs in machine code made by our compiler. One command does all of it, from a fresh clone of their crate:

```sh
bash svm/sbpf-suite/run.sh
```

In 21 of the 32 benchmarks of their crate our JIT is faster than theirs in the version that the suite runs on, 0.29.0, and in 20 it is faster than theirs in 0.32.0, the newest release, by up to 12.1x and 6.5x. In ten it is slower than each of them, among them the eight with system calls, and a transfer of the SPL token program runs at 0.87x and 0.97x. Theirs takes two precautions against hostile programs that ours does not take. [The table](svm/sbpf-suite/README.md#how-fast-it-is) has every one of them, and the count without those two, and `bash svm/sbpf-suite/speed.sh` measures it again on your machine.

[svm/sbpf-suite](svm/sbpf-suite/README.md) also says what the suite covers and what it does not. The node itself does not run on the JIT yet.

## The swap program

![From Blood to Solana, in drops drawn to scale. 693 lines of Blood, 28 KB, become 3.4 MB of LLVM code for Linux with blood build --emit ir. With Blood's runtime cut out, 387 KB are left. Solana's LLVM makes an sBPF v3 program of 16,496 bytes of it, on mainnet.](docs/images/amm.png)

Blood builds for Linux, not for Solana. [`amm/build.mjs`](amm/build.mjs) takes the LLVM code that Blood writes, cuts its runtime out, and has Solana's own LLVM make a program of it.

Mainnet runs **version 1** at `PLafnwrJGwLXdytfQE37dTrVnjRii9gbGUkt88ioFqm`: 16,496 bytes, built from commit `3085332`. This branch holds **version 2**, 17,408 bytes, which needs 42% fewer compute units of its own for a swap and is not on mainnet. So a build of this branch does not match mainnet, and one of that commit does, with the compiler of that day, version 0.0.23 of Blood:

```sh
git checkout 3085332
blood toolchain install 0.0.23   # version 0.0.23 of Blood goes beside the one you have
BLOOD_TOOLCHAIN=0.0.23 RPC_URL=https://node.bloodclient.app/state/rpc npm run amm verify
```

[docs/amm.md](docs/amm.md) has the formulas, the instructions and the tests.

<table>
  <tr>
    <td width="50%"><a href="https://screener.bloodclient.app"><img src="docs/images/screener.jpg" alt="The screener with its live list of coins"></a></td>
    <td width="50%"><img src="docs/images/coin.jpg" alt="The page of a coin with chart, trades, holders and swap"></td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/images/map.jpg" alt="The bubble map of a coin: a bubble for every holder, and in one colour those who bought it together or sent it to each other. Beside it every group, with what it bought or sent together and what it still holds"></td>
  </tr>
  <tr>
    <td><a href="https://bloodclient.app/clients"><img src="docs/images/clients.jpg" alt="What Solana's nodes run: a blood tube for every client, as full as it has nodes"></a></td>
    <td><a href="https://bloodclient.app/launchpad"><img src="docs/images/launchpad.jpg" alt="The launchpad: a rocket before the moon, and below it the coins"></a></td>
  </tr>
</table>

## Run it

You need Linux, or Windows with Ubuntu in WSL, and:

- Node.js 24
- Blood 0.0.28 for `node/`, `svm/`, `state/` and the programs, with `clang` and `lld`:
  ```sh
  curl -fsSLO https://github.com/anomalyco/blood/raw/HEAD/tools/install/install.sh
  sh install.sh --version 0.0.28
  ```
- Rust for `studio/`
- LLVM and Solana's platform tools v1.57 to build the programs ([docs/amm.md](docs/amm.md#build-it-yourself))

```sh
npm run play
```

starts a node of your own and the site on http://localhost:4710. The node finds the network by itself and checks every block, without a key and without an RPC. For balances and pools the site asks our RPC, unless `STATE_URL` names a state server of your own. Prices need the engine as well, and the engine needs that state server. It wants a big machine: the full snapshot alone is a download of more than 130 GB.

### Tests

```sh
bash node/blood.sh test                                # the node
bash svm/blood.sh test                                 # the virtual machine, the engine, and every block in full
bash state/blood.sh test                               # the database and the RPC
node svm/conformance/official.mjs                      # the virtual machine: Firedancer's vectors
node svm/conformance/runner.mjs                        # the same with 62 vectors of our own
bash svm/sbpf-suite/run.sh                             # the JIT in Solana's own sBPF test suite
npm run amm test                                       # the swap program, formulas and LiteSVM
bash propamm/propamm.sh test                           # the Prop-AMM
node blood-solana/verify-exploits.mjs                  # the eight exploits that must not build

cargo test --manifest-path studio/Cargo.toml
npm --prefix edge test
node --test packages/verify/verify.test.ts

npm --prefix web ci                                    # the site
node web/src/lib/docs/check.mjs                        # do its docs still quote the source as it is?
(cd web && npx next typegen && npx tsc --noEmit)
npm --prefix web test
```

[`deploy/ci/ci.yml`](deploy/ci/ci.yml) runs all of them on GitHub except those that need Blood. It is not switched on: for that it has to lie in `.github/workflows/`.

### Docker

```sh
docker build -t bloodclient .
docker run --rm bloodclient --help
docker run --rm -p 8090:8090 -v blood-state-data:/data bloodclient state
```

## Before you put money in

- Nobody from outside has audited `amm/`, `propamm/` or `blood-solana/`. The swap program can still be changed by its deploy key.
- Blood 0.0.28 is young, and so is this project.
- The Instant Wallet of the site lives in your browser and nowhere else. Export its key before you put money in: whoever clears the browser's data without a copy loses it.
- Blocks from before our database began are not here, and neither are compressed NFTs.

[SECURITY.md](SECURITY.md) says how to report a security problem.

## Documentation

| Page | What it is about |
| --- | --- |
| [docs/node.md](docs/node.md) | Gossip, repair, shreds, hashes and QUIC, down to the bytes |
| [docs/amm.md](docs/amm.md) | The swap program: instructions, formulas, how to check what is on mainnet |
| [docs/site.md](docs/site.md) | How the site is built |
| [docs/notes.md](docs/notes.md) | What mainnet and Blood have taught us |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How to take part |

## License

[MIT](LICENSE). The name Blood Client and the logo are not part of it.

Built with [Blood](https://github.com/anomalyco/blood) by Anomaly. Thanks to [arihantbansal/blood-token](https://github.com/arihantbansal/blood-token), who first brought Blood's LLVM code onto Solana.
