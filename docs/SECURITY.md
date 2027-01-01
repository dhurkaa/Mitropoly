# Security and economy integrity

Model: no accounts. The browser generates `clientId` + `secret` (localStorage); the store keeps a
SHA hash of the secret with the record. Player IDs are public (every lobby snapshot carries them);
the secret is the only credential. All client input is untrusted.

## Fixed on this branch
| ID | Was | Fix | Test |
|---|---|---|---|
| H1 | The store's cache is shared by all lobbies and `store.peek(id)` has no key check. Joining any lobby with a victim's ID (wrong secret) left a `walletError`, but buying cigarettes, darts entry fees and gifts read the cached record anyway: a stranger could spend or siphon someone's Maka and see their stats. | (1) `RoomManager.admit`: a saved ID only enters a lobby with its own key, checked before `enterRoom`. (2) `Room.record(id)` replaces every `store.peek` in `Room` and returns nothing for a player whose key was refused (`walletDenied`). (3) A player whose wallet load is refused after entering is removed. | `test/security.js` (fails without the guard) |
| — | No rate limits on `move`, `chat`, `rtc`, `peek`, `avatar`, `voiceLine`, `create`/`join`; `rtc` relayed payloads up to 512 KB | Token buckets per connection (`server/rateLimit.js`), 16 KB cap on relayed signalling | `test/security.js` |
| L3 | `/api/voice/:code/:id/:line` looked up arbitrary property names (`__proto__`) | only real line names | `test/security.js` |
| M2a | A corrupt `players.json` started the server empty and the next save overwrote it (every wallet gone) | the unreadable file is renamed to `players.json.unreadable-<time>` first; if that fails the server refuses to start | `test/security.js` |
| — | No security headers | `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` (no CSP yet: inline import map + Google Fonts need a nonce/hash plan) | — |

## Custom boards (2026-12-09)
- Boards belong to a player ID; the first board call creates that ID's record so its key binds it
  (`admit` + `store.ensure`). Only the owner edits/deletes; copies by share code belong to the copier.
- Everything is re-checked on the server on save and at game start (`boards.check`): text cleaned of
  HTML, whole numbers in range, rents rising, pictures JPG/PNG/WebP ≤200 KB each, ≤2 MB per board,
  20 boards per player, `boards` events rate-limited. Socket buffer raised to 3 MB for that.
- Open: a board with 2 MB of pictures is broadcast to the whole lobby when picked.

## The club expansion (2027-01-01)
- **Spy, Werewolf, Liar's Table, Blackjack:** events go to everybody, so nothing secret is ever in one; hands, roles and the secret place are only in the snapshot of whoever owns them.
- **Maka outside a wallet** (bounties, side bets) is held through `server/held.js`: taken at once, written into the saved progress of whoever paid, and given back when the wallet is next loaded if the server holding it is gone. `test/fun.js` checks that none is lost or made. Side bets are paid by the club at fixed odds, so friends could agree on a result to win Maka; the host's limit (100 by default) keeps it small.
- **A raid never moves Maka:** confiscated means `spendBlock` refuses until the time is up.
- **`profile`** checks the player's key, like joining does.
- **Wall of Fame:** JPEG data only, 200 KB, 18 pictures a lobby in memory, one every 8 seconds; the list carries no pictures, they are asked for one at a time.
- **Creator password** (`server/creator.js`): compared on the server as an scrypt hash in constant time; ten wrong ones for the whole server together, then one a minute. A player who gave it gets a mark in their saved progress (an HMAC of their ID), so it is useless on another record and after the password changes; it is never sent to a browser. It only works through `record()`, so knowing the creator's ID is not enough.
- **Weather:** the server asks api.open-meteo.com every 15 minutes while somebody is in a lobby. Only Mitrovica's coordinates are sent. `WEATHER=off` stops it.

## The public release (2027-01-01)
- **Reports and bans** (`server/safety.js`): one report per player and target, rate-limited, forgotten after 90 days; three different players hide a character's pictures or a board. Somebody with several browsers can still reach three: the creator can clear it.
- **Pictures** are only accepted from players who agreed to the rules, and only shown in their lobby. Nothing looks at them automatically.
- **Public lobbies** refuse blocked words and Friends Packs; whoever was sent out cannot come back in. A ban is on a player ID, so a new browser gets around it.
- **deleteAccount** checks the key, also for banned players, and removes the record, boards, reports, pictures on the walls and the names in others' records.
- **Voice** goes directly between players, so they can find out each other's IP address. The Privacy Policy says so.

## Open (from the server audit, 2026-12-08; verify before fixing — H2–L4 were traced by a sub-audit, not re-verified line by line)
| ID | Finding | Suggested fix |
|---|---|---|
| H2 | **Maka can be minted.** Any new 8–64 char ID gets a wallet equal to the lobby's buy-in (host can choose up to 20000); `rebuyWaits` accepts 0, making rebuys unlimited. Chips can then be dumped to a main account. | Fixed server-side starting balance; a floor on rebuy waits; cap new IDs per IP. **Needs an owner decision** (it changes house rules). |
| H3 | Darts winnings/refunds paid in lobby B while seated at poker in lobby A are overwritten when A saves the stack (absolute write). | Block Maka tables while in a paid darts game anywhere, or move to balance + deltas (ledger). |
| H4 | Any seated Okey player can switch the table to Maka mode; everyone who can cover 4× the bet is charged each round, AFK players are auto-played. | Per-player opt-in before the first Maka round; unseat AFK players. |
| M1 | Host kick mid-hand folds the player (their pot share is lost); no ban list, kicked players rejoin. | Defer the kick to hand end or refund; per-lobby kick list. |
| M2b | Database unreachable at boot → silent fallback to the JSON file (on Render's temporary disk that data is lost and out of sync with the database). | Fail hard, or retry, when `DATABASE_URL` is set. Needs a deployment decision. |
| M3 | Hard crash loses in-flight Okey/darts pots and up to 250 ms of writes; shutdown keeps ticking after `saveAll`. | Stop timers and sockets before the final save; ledger with pending entries. |
| M4 | Resource growth: unlimited lobby creation (now rate-limited per connection, not per IP), store cache never evicted, voice clips ~270 KB × 7 × 20 per lobby. | Per-IP limits, cache eviction, global memory cap for clips. |
| L1 | Squatting: a fake copy of an ID in lobby X locks the real player out of X; two simultaneous first loads of a brand-new ID race. | Mostly closed by `admit` for saved IDs; the brand-new-ID race remains. |
| L2 | Okey: sitting in a seat just vacated between rounds can show the previous rack. | Clear `hands[seat]` on leave in every phase. |
| L4 | Prisma `chips` is a 32-bit Int. | BigInt, or cap balances. |
| — | Movement is clamped to the room but not validated (teleporting is possible; positions gate only cosmetic range checks such as the bar zone). | Speed check server-side if positions ever gate anything valuable. |

## The economy the game should have (design target, not built)
An append-only ledger: `{ id, playerId, delta, reason, ref, idempotencyKey, at }`, balance =
sum; table stacks are escrow entries, not absolute overwrites; every payout carries an
idempotency key; interrupted operations are settled from pending entries at boot. Maka stays
fictional: no purchase, no cash-out, no paid random rewards, nothing pay-to-win.

## Privacy
No accounts, no email. The player can delete everything (Legal → Privacy Policy). Voice is peer-to-peer WebRTC and never recorded; recorded voice lines are
explicit uploads kept in memory per lobby. Shirt images are sent to everyone in the lobby.
