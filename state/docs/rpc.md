# What the RPC says, and when it refuses

These are the rules that the answers of the [database](../README.md) follow. Comments in the code name their sections.

Two laws stand above everything else.

1. **Never a wrong number.** What is not known exactly is refused with an error, or told at an older slot that is named. It is never guessed, and never filled in with `0`, `null` or an empty list. `null` and `[]` are statements: "this account does not exist", "nobody holds this", "this has not landed". People send money on them.
2. **The slot in `context.slot` is the slot at which the whole answer is right.** Not the newest slot, and not the slot of one part.

## 1. The slots

| Name | Meaning |
|---|---|
| T | the newest recorded block |
| X | the slot of the newest snapshot layer. Every account is known exactly as it was at X |
| C | the highest slot that the recorded blocks reach from X without a gap. An account that no block after X may write still has its value at C |
| finalized | the newest block that the validators' votes have made final, and at the latest the one 32 slots behind T |
| settled | the newest slot up to which the results of all transactions are known, or given up after 700 slots |

X is usually 100 to 400 slots behind T, settled about the same.

- `getSlot` with `processed` and `confirmed` is T, with `finalized` it is the finalized slot.
- **One or more accounts:** C if no block after X wrote any of them. As soon as one was written, the full replay is asked for the value after the newest block (`REPLAY_URL`), and the engine for what the replay does not have. If nobody is sure, the answer is that of X. The slot of an answer with several accounts is the lowest one of its accounts.
- **Lists** (program, owner, mint, delegate, largest holders, supply) are always those of X. A block after X may have made an account that no index has yet.
- **What the chain writes by itself,** without a transaction that names it: the sysvars of every block, the accounts of the validators, in the first blocks of an epoch also those that hang on stakes. Which block wrote them last nobody can tell, so an answer with one of them stands at exactly the block that the full replay stands at. Without a replay they are those of X.
- An account that is in doubt is told by the full replay if it has it, and otherwise at its older slot, alone. It is never put together with accounts at X.
- The replay's word counts because the bank hash that it came to is the one that the chain has for that block. `rentEpoch` is in no hash: it stays as it is stored, and is 2^64 - 1 once a transaction has changed the account. If a transaction may have written an account without changing it, and the mark was another one, the answer is that of X.
- If T is more than 1,500 slots ahead of X, accounts are refused with `-32016`.
- With `finalized` an answer must not be newer than the finalized slot.
- `minContextSlot` above the slot of the answer is refused with `-32016`, and `data.contextSlot` names the slot that there is. Every method that takes it has to look at it, apart from the ones that send.
- What the engine says about an account is told only if the engine is sure of it, and with `finalized` only if that block is final. Nothing of what the replay or the engine say is ever written into the store.

## 2. `processed`, `confirmed`, `finalized` for the result of a transaction

That a transaction is in a block is known at once. How it ended is not in the block. There are three sources, in this order:

- **The full replay**, a fraction of a second after the block. It runs every transaction itself and says nothing before the chain's own bank hash has come out. So its word is `confirmed` at once, and `finalized` as soon as the block is.
- **Our own engine**, while the replay is away or behind. That is what `processed` means on Solana: this node has run it itself.
- **The validators**, about a minute later. What only the engine has told is `confirmed` once one of them tells the same, or two where the engine has no word. What the replay has told is held against one of them all the same. The bank hash proves the balances, but not the words of an error: if a validator names another error, a second one is asked, and what both say stands.

The engine's word at once counts only if all of this holds, otherwise the transaction waits for two validators and is told neither as failed nor as passed:

- the engine tells it at all (it leaves out what depends on an account that it is not sure of);
- the block that it ran has the same blockhash as the recorded block of that slot;
- all lookup tables of the transaction are known;
- the fee is the one that the message asks for, and the lamports before equal the lamports after plus the fee;
- a failed one changes nothing but its payer's lamports, by exactly the fee;
- it names no validator (vote account, identity, fee collector): the chain pays those without a transaction, so the engine is wrong about what they have. The sysvars that change in every slot are no reason;
- the engine has not taken the block back afterwards.

If the replay does not answer, or is five slots behind, the engine tells the results in its place. Both give the same answers under `/market/results/<slot>`; those of the replay are version 2, where the accounts of a transaction stand in Solana's order.

If the chain leaves a block, everything said about it is void, and the status goes back to `null`.

**A failed transaction** pays its fee and changes nothing else. With `AccountNotFound`, `InsufficientFundsForFee`, `InvalidAccountForFee`, `AlreadyProcessed` and `BlockhashNotFound` it has paid nothing: `fee` is 0.

## 3. Answers that end somebody's wait

This is where people lose money: a client that believes that its transaction has not landed signs a second one.

- `getSignatureStatuses` gives `null` while nobody knows the result, with `context.slot` = settled. web3.js asks again while that slot is below the one where the nonce was used, and takes a transaction that is not confirmed by then for lost. So as long as anything in the answer is `null` or only `processed`, the slot is the settled one, even though a `processed` status can name a newer slot.
- `getBlockHeight`, `getEpochInfo` and `isBlockhashValid` say when the time of a transaction is over. They speak for the settled slot, whatever the commitment, and even a moment later than the statuses, so that a result is heard before "too late" is.
- `getLatestBlockhash` names the newest recorded block at once, with `lastValidBlockHeight` = its height + 150.
- A result that nobody will tell any more (settled has passed it) is refused with `-32016` and named in `data.unverifiedSignatures`. `null` would say that it has not landed.
- `includeUnverified: true` (ours) shows every transaction that is in a block, without `err`, with `execVerified: false`.
- `confirmations` is `null` when finalized, otherwise the blocks on top, at most 31. For `processed` it is 0.
- `getSignaturesForAddress` leaves out what has no known result, goes on below it so that a page is full, and names what is missing in `blood.unverifiedSignatures` beside `result`. It is refused where the caller could draw a wrong conclusion: with `until`, and when the first page would be empty. An unknown `before` is `-32602`, never an empty page.

## 4. Blocks and transactions

- `meta` is `null` until the result is known. Then it has `err`, `status` and `fee`.
- Balances, token balances, logs, inner instructions, units and return data come from the engine, and only if everything between two exact slots fits the chain. Until then `preBalances` and `postBalances` are `[]` (web3.js breaks on `null` for SOL balances), and `preTokenBalances`, `postTokenBalances`, `innerInstructions` and `logMessages` are `null` where nobody knows them.
- A block that is not here and a slot that the chain passed over are two things: `-32004` and `-32007`. Skipped is only a slot that the next recorded block has passed over. Older than the first recorded block is `-32001`.
- `getBlocks`, `getBlocksWithLimit` and the performance samples are refused if a block may be missing in the range.
- `rewards` are not recorded, so the field is left out.
- Versions: legacy, 0, and 1 (first byte `0x81`, the signatures are the **last** 64·n bytes, n is the second byte). More than half of all transactions are version 1. A caller without `maxSupportedTransactionVersion`, or with one that is too low, gets `-32015`, for a block as soon as one transaction in it is newer.
- The order of the keys everywhere: the keys of the message, then all writable ones out of the lookup tables, then all read-only ones. `accountIndex`, `programIdIndex` and the lists of balances follow it.
- A lookup table that was closed before our first slot is unknown. Then the transaction is written as with `json`, which names the table and the places in it. A table that closes later is kept for good.
- Solana lists token balances only if the transaction names one of the two token programs.
- Bytes of a kind that we cannot read are given as base64, so that the rest of the block can still be told.
- Encodings: `json`, `jsonParsed`, `base64`, `base58` (up to 128 bytes, more is `-32602`), and for accounts `base64+zstd`. `transactionDetails`: `full`, `accounts`, `signatures`, `none`.
- An answer may be cached for good only if its slot is final and nothing in it can still become known.

### Compact summary rows after full blocks drop

Once a full history volume is dropped, compact summary rows (`BSUM` v1) keep answering the state doors while Solana's full-data RPC methods stay unchanged:

- `GET /state/tx/<signature>`: answers identically while the full block exists. Once the full block volume is dropped, answers `200 OK` with `"summary": { signature, slot, place, blockTime, payer, other, lamports, mint, amount, kind, fee, err }`. Unknown balance fields (`other`, `lamports`, `mint`, `amount`) and unknown `blockTime`/`fee` are explicitly `null` (never `0` or a guess). When execution outcome is unknown (`execVerified: false`), `fee` is `null` and `err` is omitted. When execution outcome is known, `err` preserves the exact JSON value that `getTransaction` returned.
- Canonical `kind` strings: `sol_transfer`, `token_transfer`, `swap`, `token_mint`, `token_burn`, `account_open`, `account_close`, `stake`, `other`.
- `getSignatureStatuses`: when `searchTransactionHistory: true`, may answer from a summary row because `slot` and `err` are exact (`confirmationStatus: "finalized"`, `confirmations: null`, `status` matching `err`, or `-32016` refusal for unverified rows unless `includeUnverified: true`). When `searchTransactionHistory` is false or omitted, summary rows are not consulted.
- `GET /state/signatures/<address>` and `GET /state/address/<address>`: continue seamlessly newest-first from full history into summary rows (and `HISTORY_OLDER_URL`) with `"older": true` on each summary item and `"complete": false` on the response. Support `before`, `until`, and `limit` seamlessly across the boundary without duplicates.
- `getTransaction` and `getSignaturesForAddress`: **unchanged** — they continue to serve full blocks and complete address lists only, and do not return summary rows.

## 5. Accounts in words

- `jsonParsed` exists for both token programs, all extensions of Token-2022, multisig, sysvars, nonces, stakes, vote accounts, programs, lookup tables and validator info. The forms are those of Solana's own decoder. What cannot be parsed comes as base64 with the owner, never half parsed.
- For a sum of 0, `uiAmount` is `null` in the token balances of a transaction, and `0` everywhere else. `uiAmountString` has no zeros at the end.
- Mints of Token-2022 can carry interest or a multiplier. Their amounts are right only if the mint, the clock and the account are read at the same slot.
- Rent comes from the rent sysvar and not from a constant. It has changed: 2,575 lamports per byte-year, without the old factor of 2. Never write 3,480 or 6,960 anywhere.
- `rentEpoch` and all lamports are u64. JSON numbers above 2^53 break in JavaScript, so in proofs `lamports` is text above that.
- `getTokenLargestAccounts` gives 20. `getSupply` counts what does not circulate at the slot of the layer, and is refused until that count is done.
- `dataSlice` works for all encodings but `jsonParsed`. The filters look at the whole data, not at the slice.

## 6. Lists, filters and pages

- At most 50,000 accounts and 64 MB for one answer. More is an error (`-32005`), **never a part of the list**. `dataSlice` with length 0 helps against the bytes.
- `getProgramAccounts`: up to 8 filters: `dataSize`, `memcmp` (up to 128 bytes, base58 by default, or base64) and `tokenAccountState`. A filter that cannot be read is `-32602`. Ignoring it means answering with everything.
- `getProgramAccountsV2`: `limit` up to 10,000 (1,000 if none is given), `paginationKey`, `changedSinceSlot`. All pages belong to the filters of the first one; a key for other filters is refused.
- For a few programs the new accounts of the last blocks are shown with `processed` only, out of the engine. The other commitments stay at X.
- Lists by mint carry `"blood": {"emptyAccountsLeftOut": true}` as long as the index does not hold empty token accounts.
- A long look has a time limit (30 s) and a place in a queue per caller, so that one caller cannot stop the others.

## 7. Simulate and send

- `simulateTransaction` runs in the engine. It refuses when it is not sure. It never says `err: null` or an account as `null` on a guess. Malformed wire transaction bytes return Solana's `SanitizeFailure` simulation result rather than `-32602`.
- `sigVerify: true` is really checked: a wrong one is `-32003`. Together with `replaceRecentBlockhash: true` it is `-32602`, as on Solana.
- `simulateBundle`: up to 5 transactions, each one sees what the ones before did, and it stops at the first that fails. The signatures are checked unless `skipSigVerify: true`. `preExecutionAccountsConfigs` and `postExecutionAccountsConfigs` name up to 100 accounts. An account that cannot be told exactly makes its whole list `null`, with a note beside the result.
- `sendTransaction` tries the transaction first and refuses what must fail (`-32002`, with logs), unless `skipPreflight: true`. Only what is certain counts: whatever may land goes out. The answer is the signature, and it does not say that it landed.
- `jito: true` adds Jito, `bundleOnly: true` takes Jito alone and never the public way.
- A request that is refused must not have been sent. A request that was sent must not come back as "refused".

## 8. WebSocket

- All methods work over the socket too. 128 subscriptions, 16 calls at a time, 64 KiB for a message, 200 sockets for one address.
- The answer with the subscription id goes out before its first notification.
- `accountSubscribe` and `programSubscribe` push only what a new layer has changed, at slot X, or a value of the engine or the full replay. Who watches a sysvar or an account of a validator gets it with every block that changes it, from the replay. The same value twice is not pushed, and an older one never after a newer one.
- `signatureSubscribe` tells once and ends by itself. If the result is known already, it tells at once. Who waits is told as soon as the end is known for the commitment that was asked for, however old the block is by then.
- `logsSubscribe`: `processed` right after the block has run, the others when the result is certain, in the order of the chain. Every transaction once. If its logs are not certain: `"logs": []` with `"blood": {"logsUnknown": true}`. If its result is not known, it is left out.
- `mentions` also has to match keys that come out of lookup tables.
- Who reads too slowly is cut off, after 64 MB for one socket. **Never drop single messages in silence.**
- A block that was missed and is fetched later is not told as if it were new.

## 9. gRPC (Yellowstone)

- The default commitment is `processed`, not `confirmed` as on the socket.
- Order for a slot: transactions, block, block meta, then its status. `finalized` streams get their blocks when they are 32 deep, in order.
- `transactions` without `failed` goes out at once and has no `meta`. With `failed`, and for every `transactions_status`, it goes out when the result is known: at once for `processed`, otherwise one to three minutes later. One whose result nobody tells is left out.
- `index` is the place in the block, not a rank among those that match.
- Every filter that cannot be read or is not served is refused with `INVALID_ARGUMENT` or `UNIMPLEMENTED`. To leave out a wrong address in silence would leave an empty filter, and that matches everything.
- Statuses: processed 0, confirmed 1, finalized 2, first shred 3, dead 6. The last two only with `interslot_updates`. Completed (4) and created bank (5) are not served.
- A client that has closed its sending side goes on hearing. A `ping` is answered with a `pong`, and the server pings after 15 quiet seconds.
- 1,000 named filters for a stream, and a budget of computing time for each address. Messages can be larger than 4 MB, so the client has to raise its limit.
- There is no `from_slot`, and no entries.

## 10. Proofs

- `GET /v1/proof/block/<slot>` and `/v1/proof/tx/<signature>` show from the shreds that the leader signed that a transaction or a blockhash is in the block. They need the signed roots and all leaves of the block. If one of them is missing: `404`, never a proof with a hole. "Not yet" is `404` or `-32004`.
- `GET /v1/proof/account/<address>` is no proof out of the chain but a signed receipt. **It signs exactly the slot and the value that it shows:** a touched account is signed at X, not at C. An account that is not known is `503`, never a signed "does not exist". Without an explicit signer key (`BLOOD_PROOF_SIGNER_KEY_FILE`, `BLOOD_PROOF_SIGNING_SEED`, or `<state_dir>/proof_signer.key`), Tier-2 signing is disabled: `/v1/proof/account/<address>` returns `503` and no Tier-2 proof is attached, while Tier-1 L1 block/transaction proofs continue unchanged.
- An RPC answer carries a proof only if the request has the header `x-blood-proof`, and only beside the value that it proves. `x-blood-proof-tier` in the answer says which of the two kinds it is: `L1_CRYPTOGRAPHIC_PROOF` or `FRAUD_PROVABLE_ATTESTATION`.
- Every proof has a version. If what it shows changes, the version changes, and caches in front of it have to be emptied.

## 11. Errors

| Code | Meaning |
|---|---|
| `-32600`, `-32601`, `-32602`, `-32700` | as in JSON-RPC. A wrong type is `-32602`, never a default |
| `-32001` | older than the first recorded block |
| `-32002` | the preflight failed, or no leader took it |
| `-32003` | a signature is wrong |
| `-32004` | the block is not here |
| `-32005` | too many requests or subscriptions, or a list too long |
| `-32007` | the slot was passed over |
| `-32008` | no snapshot yet |
| `-32015` | the transaction version is newer than the caller reads |
| `-32016` | not known exactly, or `minContextSlot` is ahead |

`getLargestAccounts` is refused with `-32601`: we do not order accounts by their lamports. `getInflationReward` queries `REPLAY_URL` (`POST /replay/rewards/<epoch>` in batches of up to 1,000 addresses) and fails closed with `-32004` when `REPLAY_URL` is unset, unreachable, or has not completed the requested epoch. A batch holds 100 calls, each one counts against the limit of its caller, and one bad call does not spoil the others.

Notes of our own never go into `result`. They stand in an object `blood` beside it, where no client stumbles over them.

## 12. Traps that we fell into

- **A result out of the wrong block.** After a fork the row of a transaction can name a block that the chain has left. Always ask whether the block of that slot is part of the chain, and compare the blockhash.
- **An error text that differs.** `{"InstructionError":[0,{"Custom":1}]}` has to be the same from all sources, bincode and JSON, byte for byte after sorting.
- **Tips.** Half of all transactions pay into one of eight tip accounts, and every new leader empties them. One missed transaction there puts thousands in doubt.
- **`uiAmount` as a float.** Two JSON readers can differ in the last digit. Compare `amount` as text, and `uiAmount` with less precision.
- **Decimals of a coin that was made in this very block.** The mint is not in the database yet.
- **Votes** are not recorded as transactions. A block without other transactions still exists.
- **Several versions of one address in one layer:** the newest write wins, not the last one read.
- **A closed account** is an account with 0 lamports in the snapshot, and `null` in the RPC.
- **IPv6:** one customer has a whole /64. A limit that counts single addresses limits nobody.
- **A subscriber who comes between two steps** (looked up, not yet registered) must not wait for ever: register first, then look up again.
- **Slow readers:** memory for waiting answers needs a limit for each connection and one for all.
- **A cache in front** must not keep errors, `null`, or anything with a slot that is not final.
