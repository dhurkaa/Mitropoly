# Multiplayer protocol (Socket.IO 4, as built)

Acked events are wrapped in `safe()`: the ack is `{ok:true, ...result}` or `{ok:false, error}`.
All require a joined lobby except `create`/`join`. Limits: see `server/rateLimit.js`.

## Client → server
| Event | Payload | Ack | Notes |
|---|---|---|---|
| create | `{settings, clientId, secret, name, avatar, image, pictureRules, adult, blocks}` | `{code, you, board}` | identity admitted first; rate-limited |
| join | same + `code` | same | 20 players per lobby (`MAX_PLAYERS`, new IDs only) |
| avatar | `{name?, avatar?, image?}` | yes | name ignored while seated; image JPG/PNG/WebP < 200 KB |
| move | `{x,y,z,ry,rx,m}` | no | clamped; volatile; ≤ 15 Hz from the client |
| sit / stand | `{table, seat}` / – | yes | |
| startTycoon / resetTycoon / action | – / – / `{type,data}` | yes | Mitro Tycoon |
| poker | `{type,data}` | yes | must be seated at poker |
| peek | bool | no | only on/off is shared |
| drink, cigs, smoke, gift, giftAnswer | small objects | yes | bar and cigarettes |
| darts | `{type: create\|join\|leave\|start\|throw, data}` | yes | server computes where the dart lands |
| okey | `{type: start\|draw\|discard\|finish\|show, data}` | yes | |
| houseRules | `{rebuyWaits, cigPrice, dartsFee}` | yes | host only |
| voiceLine | `{line, data\|null}` | yes | ≤ ~270 KB audio per line |
| emote | name | no | 800 ms limit |
| chat | text ≤ 200 | yes | |
| voice | bool | yes | "I'm in voice chat" |
| rtc | `{to, data}` | no | relayed to one peer; ≤ 16 KB |
| kick | `{id}` | yes | host only |
| leave | – | yes | |
| openLobbies | – | `{list}` | public lobbies, for the start screen |
| report | `{kind: character\|voice\|board, target, reason}` | yes | once per player and target; three hide it |
| blocks | `[ids]` | yes | no calls between the two |
| friendsPack | `{pack}` / `{server}` / `{off}` / `{list}` | yes | host of a private lobby |
| deleteAccount | `{clientId, secret, sure: 'DELETE'}` | yes | key checked; everything stored is removed |
| reports | `{op: list\|clear\|board\|ban, kind, target}` | `{list}` | the creator only |

## Server → client
| Event | To | Notes |
|---|---|---|
| room | lobby | players, host, settings, scoreboard, ashtrays |
| tycoon, darts | lobby | full public snapshot |
| poker, okey | each socket | **filtered per recipient** (own hole cards / own rack only) |
| wallet | one socket | private |
| move | lobby minus sender | volatile |
| emote, chat, peek, playerLeft, tycoonReset | lobby | |
| drinkFx, smokeFx, flickFx, packFx, giftFx, shopFx | lobby | cosmetic events |
| giftOffer / giftAnswer / notice | one socket | |
| images, chatHistory, avatarImage | joiner / lobby | |
| rtc, kicked, replaced | one socket | |

## Identity and reconnect
`{clientId, secret}` live in localStorage (`makpub.session`). On every `create`/`join` the
server calls `rooms.admit`: an ID that already has a saved record only gets in with the matching
key. On socket reconnect the client re-emits `join` and gets fresh snapshots. The same player on
a second socket replaces the first (`replaced`). A disconnected player keeps their slot for 60 s
(longer while in a running Mitro Tycoon game); poker stacks are saved at disconnect; after the grace
period they are removed from every game. Host passes to the first connected player and does not
return. Empty lobbies are deleted after 30 minutes. Lobbies live in memory: a restart ends them
(poker pots and Okey/darts stakes are refunded on a clean shutdown).

## Movement
Client sends at most every 66 ms and only on change, plus a 2 s heartbeat. Remotes ease toward
the latest packet with `1 − exp(−12·dt)`; there are no timestamps, no interpolation buffer and no
server-side validation beyond clamping. Good enough for a room of friends; revisit (snapshot
buffer ~100 ms, speed validation) before positions gate anything that matters.
