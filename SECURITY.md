# Security

## Report a problem

Use [Report a vulnerability](https://github.com/blood-client/blood-client/security/advisories/new). Only you and we can read what you write there. Please keep the details out of issues and pull requests until there is a fix.

Say which commit you looked at, what happens, and how to make it happen again. A small test, packet or transaction that shows it helps more than a long text.

Try things on your own copy. `npm run play` starts a node of your own, `npm run amm test` runs the swap program in memory. Leave pools alone that hold other people's tokens.

## What is in scope

The newest commit on `main`, and the program that is on mainnet now.

| Part | For example |
|---|---|
| [`amm/`](amm), on mainnet at `PLafnwrJGwLXdytfQE37dTrVnjRii9gbGUkt88ioFqm` | Taking more out of a pool than the formulas give. Making somebody's shares worth less. Signing for a pool from outside. Locking others out of it |
| [`amm/build.mjs`](amm/build.mjs) | A build that does something else than its source says |
| [`node/`](node) | A packet that stops the node, makes it read past an end or fills its memory. A forged block that passes. Handing in a transaction without the `SEND_KEY` |
| [`state/`](state) | A snapshot or a question that stops the database, fills its memory or its disk, or makes it tell a value that is not the chain's |
| [`svm/`](svm) | A block or a transaction that stops the replay, or that it runs otherwise than the chain did |
| [`web/`](web) | A transaction that does something else than the page shows. Getting at the RPC address the server keeps to itself. Running a script in somebody's browser |

Problems in Blood itself belong to [anomalyco/blood](https://github.com/anomalyco/blood). Problems in Solana, its token programs, pump.fun, a wallet or an RPC belong to those projects.

Some things are known already. The node does not check the bank hash. It hands a block on before the votes for it are there, and checks those once a later block brings them. Whose turn it was to lead it knows from a list that our state server draws from the stakes in a validator's snapshot. Until it has that list, in the first moments after a start or without a state server, three helpers that lie together can show it a block they made themselves. The [docs](https://bloodclient.app/docs/limits#open) list this and the other open ends. For the swap program they are below.

## Before you use the swap program

Do not put in what you cannot lose.

- Nobody outside has audited it. The [tests](docs/amm.md#build-it-yourself) look for the mistakes somebody thought of, and only for those.
- Blood is pre-alpha. The program is compiled with version 0.0.28, and [a script](amm/build.mjs) rewrites what the compiler prints before Solana's tools finish it. A mistake there would not show in the source.
- The program can still be changed. Whoever holds its deploy key can put other code in its place, and that code could empty every pool.
- The same key can close the program. Its address can then never be used again, and what is in the pools stays there for good.
- A vault can be frozen. Mints with a freeze authority are allowed, because USDC has one. While a vault is frozen, nobody can swap in that pool or withdraw from it.
- A token can be printed. The program does not look at the mint authority. Whoever holds it can make new tokens and sell them into the pool.
- Nothing can be called back. No instruction pauses a pool, and none returns tokens that were sent straight to a vault.

It is also new: it has been on mainnet since 28 December 2026.

[docs/amm.md](docs/amm.md#on-mainnet) says how to compare the program on mainnet with your own build. The answer only holds until the next change, so ask again before you rely on it.
