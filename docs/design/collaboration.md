# Editing one song together

**Proposal.** Start with an exchangeable set of edits. Then let one copy of Bloodline accept those edits in
order while a room is open. The host is a musician's browser running the same `session` package as the guests.
The static site keeps working without an account. Nobody has to operate a public service to ship the first step.

A guest can edit the bass while the host trims the vocal. Each hears their own gestures immediately. A check
beside an edit means the host has saved it. A striped edge means it is still private. If they both change the
same vocal, the second person gets a comparison and keeps their version. Never silently overwrite the room with
a laptop's copy from yesterday.

## The decision

Today [session](../../session/session.blood) stores the whole Project before a gesture, separate from the samples.
A drag can restart from that snapshot on every move. `rev` can change many times before commit. Loading a saved file
replaces the project and clears history. The room therefore needs its own sequence and history of **committed
gestures**. Keep local undo and the current [plan contract](../architecture.md) for ordinary projects. Never send
audio-thread plans between people.

Consider three designs. A snapshot here means replacing the room head if its base is current. The CRDT alternative
is a map of objects with deletion markers, ordered track positions, last-writer registers per field and immutable
placement intents. The proposed operations are checked by an ordered host.

| Two people edit from the same base | Whole snapshot | Replicated structure (CRDT) | Ordered operations |
|---|---|---|---|
| Drop clips across one another | First save wins. Redo the second drop by hand | Order placements by logical time and actor. Replay overlaps and derive fragments with stable identities | Later accepted placement wins through `place`. Preview changed victims before accepting a stale drop |
| Split at beat 6 while another splits at 7 | Reject the second file | Store cuts in source coordinates and derive three pieces. Decide which inherit later edits | First split creates a new id. A stale split offers the surviving piece containing the cut and needs confirmation |
| Trim the left and right edges | Reject even disjoint edge changes | Independent edges can cross. Need a deterministic minimum-length repair and fade rules | Treat source window and fades as one value. Reapply the second trim only after preview |
| Move two tracks before Bass | Reload and redo one move | Fractional positions plus a tie break converge. Need rules for concurrent moves of a group | Resolve the stable anchor in the current list. Accept both in host order if neither target moved |
| Change tempo while someone places audio | Reject unrelated mixer edits as well | A tempo register converges but may change which intervals a placement cut | Preserve start beats and source seconds. Recheck any placement computed under the old tempo |
| Delete a track while someone edits its clip | Loser keeps a separate song | Delete wins. Must keep tombstones, membership and orphan policy | Reject stale deletion or stale child edit. Offer to copy the work to a new track |

**Cost in Blood.** Snapshots reuse `save/load`, need a compare-and-swap wrapper and force rebuilding history and
peak tables for every remote edit. They make good checkpoints. A CRDT would change identity, ordering, compaction,
undo and the meaning of destructive overlap in [clips.blood](../../session/clips.blood). It suits rooms that must
remain writable without a host but requires a second model to project into today's Project. Choose ordered operations.
Add an edit type, a checked dispatcher using existing session methods, stable identities, a change record and an
inverse. This preserves the local placement rules, costs one round trip to confirm and loses shared writes when the
host leaves. **Offline editing still works.** The alternative when the host is away is a private branch.

## One edit, end to end

1. **Join.** Negotiate room id, incarnation, last accepted sequence, protocol, project schema, edit semantics, device
   catalogue and render version. Send a validated checkpoint plus the contiguous suffix of the log or just the suffix
   when the checkpoint matches. An acknowledgement names the incarnation, sequence and state digest. Compute it
   over canonical session fields, ordered resource descriptors and stable ids, excluding local caches, cursor,
   history and plan counters. Specify numeric widths, little-endian finite floats, canonical zero, length-prefixed
   UTF-8 and sorted unordered tables. Never compare ad hoc JSON output.
2. **Edit.** Keep a confirmed Session and an editable preview in Blood. At `begin` save the stable targets and
   relevant base values. During the drag use `restart` locally. Remote commits advance the confirmed copy. Redraw
   previews over that copy after rechecking targets, without replacing the gesture's original evidence. If the
   target changed, keep the last preview for comparison. At release submit one intent. Cancel drops the preview.
   A solo project does not need both copies.
3. **Identify.** A proposal carries room, incarnation, actor, operation id, last seen sequence, dependencies, kind,
   arguments and expected versions. For example, trim clip C to beat 6 given window version 12 and tempo version 2.
   Author comes from the authenticated channel. Ignore client wall clocks. Use persistent random object ids in the
   room, including separate ids for new fragments and immutable resources. Keep a session-owned bijection to the
   bounded local numeric ids used by wasm. Offline creators can both allocate local clip 42. The host remaps
   references and returns the accepted mapping. Retire deleted identities and never recycle them for new objects.
4. **Validate.** The host deduplicates by actor and operation id, checks role and limits, resolves every target
   and runs the command on a scratch copy. Missing any member of a multi-clip move fails the whole proposal even
   though local move ignores unknown ids. Record actual reads and writes, including victims, tails, automation,
   routes and neighbouring order anchors. Compare a stale intent with the current effect. Accept unrelated changes.
   Require fresh consent for new cuts, newly clamped values or changed targets. A confirmation names the preview's
   base and expires on another conflicting edit. Do not hold a global lock while waiting.
5. **Commit.** In one IndexedDB transaction append the accepted command, resulting ids, before/after fields and
   resource pins, update the head and save the deduplication receipt. Only after success swap the confirmed Session
   and broadcast the numbered result. If storage fails, stop accepting writes and keep previews exportable.
   A retry returns the same result. A reused id with different contents is an error. Compact receipts only after
   closing that incarnation or expiring clients into explicit resync.
6. **Apply.** Peers consume contiguous results through the same checked dispatcher. Assert affected fields, assigned
   ids and the digest. On a gap request the suffix. On mismatch stop shared playback, keep private edits and request
   a checkpoint. Rebuild previews in dependency order. Emit normal local plans on the next UI frame. No network
   processing, decoding or allocation in `bl_render`. JS owns sockets and byte transport only.

Use one host writer per room, protected by the existing tab lock, with a separate database namespace per room and
private branch. Never promote a guest after a timeout. On loss of host, freeze the last acknowledged head. The
original host may resume from its journal. Explicit handoff pauses writes, drains receipts, transfers a checked
checkpoint and log and starts a new incarnation with fresh invitations. If no handoff is possible, duplicate
into a different room and show the fork. An acknowledgement guarantees host-local storage, not a cloud backup.

### Why a move needs more than an inverse delta

At 120 bpm, clip A covers beats [0,8) from offset zero. I drop B across [2,4). The head of A keeps its id, the
tail gets C starting at beat 4 and source second 2. My receipt records A before and after, the cleared fade,
the creation of B and C, and the affected span. You pan the track. I undo. The host checks those three clip
versions and the current occupancy of [0,8), removes B and C and restores A including its fades. Your pan stays.
If you trimmed C instead, removing it would erase your work. Undo offers **Restore on a new track** or **Keep both
as they are**. It never restores my whole Project snapshot over yours.

In room mode Ctrl+Z asks for the latest still-applied gesture by **me**. The host derives a compensating edit from
its own receipt. Require unchanged written field versions, identity and membership, geometry dependencies and no
new dependants on created objects. A later write of the same number still counts as a write. Restore removed
objects only if their parent, resources and routes remain valid. Undoing a deletion restores its old identities
with a new lifetime version so stale commands cannot latch on. Redo inverts the compensation under the same
guards. A new local edit clears my redo choices. A pending proposal can be withdrawn before acceptance, otherwise
request compensation after acknowledgement.

Offer the latest 100 room gestures in total or 200,000 retained clip records, whichever binds first. Also cap
receipt bytes at 32 MiB. Show the earliest undoable action and warn before accepting an edit too large to undo.
Checkpoint on reaching a bound and before closing. Older history is recoverable only from a named save.
Extend sample retention beyond `drop_sample` and the autosave sweep to include pending work, receipt references,
checkpoints and uploads. For [future devices and notes](devices-and-notes.md) include sends and lanes in a delete,
keep immutable note-list ids, and send source plus stretch settings. A cached render is disposable unless that
exact render was selected as the room reference.

## Getting the same sound

Send metadata first. The manifest names each immutable recording by a digest of its format and ordered content.
Use the importing session's planar float32 PCM, declared sample rate, channel count and frame count as the
reference. Re-decoding the same lossy original on every browser risks different lengths. Preserve the original
separately when available. Transfer losslessly compressed chunks only when both sides support the same lossless
representation. Existing peaks give a useful screen before audio arrives.

1. Validate the project and manifest, reject impossible byte counts, compare against verified local content and
   ask for storage permission or a smaller selection if necessary. Keep the unshared browser project intact.
2. Give edits and transport their own priority queue. Fetch instrument dependencies and short sounds touching
   the playhead, loop and next bars first, then the remaining audible tracks, then muted and unused recordings.
   Use 1 MiB independently verified chunks, split into small transport messages with backpressure. Persist
   verified ranges and resume only missing chunks. Request from the owner first and another authorised holder
   if necessary. Never accept a URL supplied by a guest as a fetch instruction.
3. Today's engine can play a missing sample as silence. Show **Waiting for bass.wav** and a per-track progress
   count. Keep it silent until the full sample is verified and uploaded through the existing chunk path.
   Do not present partially filled audio as ready. Offer a separate, clearly marked preview mix if the host
   supplies one. An upload that is only on one laptop is marked **One copy** until replicated. Pin that copy.
4. Free scratch space on verification failure. Do not mark a corrupt chunk received. On quota exhaustion stop
   requesting data, keep the edit log and offer export. A full-quality shared start or export requires all
   required resources, completed renders and the same accepted revision. Missing audio never silently enters a
   final bounce.

At 48 kHz stereo, ten minutes is 230.4 MB before compression. Two gigabytes take at least 800 seconds at 20 Mbit/s
per copy. Use streaming reads, a bounded receive window and the existing sample-size checks. No whole-room buffer.
A room with three guests downloading everything directly costs the host 6 GB of upload. An optional cache can
trade 2 GB of host upload for 2 GB of storage and 6 GB of service egress, plus protocol overhead.

## Connection and privacy

| Route | What has to run and who pays | Who can read the music | Restricted network |
|---|---|---|---|
| WebRTC data channels | Signalling and often TURN. Direct transfers cost peers bandwidth. The operator pays for TURN traffic when relayed | Peers. The encrypted channel protects data in transit, while intermediaries see connection metadata. Authenticate the peer before transfer | Direct UDP can fail. Try TURN over TLS on 443. Some proxies still refuse it |
| Room relay over secure WebSocket and HTTPS | A process with expiring rooms, membership and bounded queues. Its operator pays compute and egress. Durable storage costs extra | With transport TLS alone the relay operator and members can read contents | Try HTTPS polling and uploads if upgrades fail. A blocked domain still fails |
| Members' own storage or files | Manual exchange costs no Bloodline hosting. A storage account may charge its owner for space and requests | Anyone granted access and potentially the provider for ordinary unencrypted files | Plain file exchange works offline. Automatic sync depends on the provider, permissions and cross-origin support |

**Choose file exchange first, then an optional user-supplied relay.** It needs no incoming connection on the
musician's computer and gives a straightforward fallback for strict networks. No default public relay, automatic
upload or claim of end-to-end secrecy. A managed service would require a separate owner decision, spending cap,
retention terms and abuse response. Estimate service cost as monthly process cost plus stored GB-months plus
outbound GB times the operator's published rates. Prefer expiring queues and direct authorised downloads. Add
WebRTC as an optional bulk path only if transfer costs justify it. Keep the same host ordering on every route.

See the [WebRTC TURN guide](https://webrtc.org/getting-started/turn-server),
[MDN on data channels](https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API/Using_data_channels) and
[OWASP's WebSocket guidance](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html).

### Membership and local safety

Treat the chosen relay as trusted infrastructure. Show its address and the privacy boundary before joining.
Authenticate users through an established provider. Invite links carry one-use, short-lived random tokens in
the fragment. Remove the fragment immediately, redeem over TLS, keep tokens out of logs, and require owner approval
of the signed-in identity. A link alone never grants project data. Start as listener, explicitly grant editor.
Only the owner manages membership, invites, handoff and deletion. Check origin on upgrades, authorise every
message and range read, use expiring sessions and revoke them on removal. Close sockets, cancel transfers and
invitations and increment the membership generation. Old grants fail even on reconnect. Downloaded copies cannot
be recalled. Do not share secrets or local file handles with peers.

Limit rooms initially to four members. Bound message size, decoded depth, pending bytes and proposal rate per
member before dispatch. Start at 64 KiB per edit, 32 queued proposals, 10 commits/s sustained and a separate
throttled media budget. Split large imports into staged resources and a bounded final reference. Reject unknown
commands, non-finite fields and forged ids. Reuse the load and edit checks even for the host. Treat names as plain
text. Never accept remote code, devices outside the catalogue, host effects, playback volume changes outside
the shared mix or permission prompts. Local output mute and level always win. Disconnect a flooding guest.

## Leaving, returning and listening

**Offline for a day.** Save the acknowledged checkpoint, a private branch and a durable outbox with stable operation
ids. Reopen offline into the private branch. On return authenticate again, check compatibility and fetch missing
receipts before resending anything. If the base has expired, compare the saved base, current room and private
result on a scratch Session. Recheck each proposal in order. List clean, conflicting and dependent edits separately.
Allow submitting the clean set after preview, copying a conflicted track under a new id, or saving the private song.
Never infer acceptance from similar names. A removed member can keep a local copy but cannot submit.

**Versions.** Use the intersection of declared optional features only. Require identical edit semantics and
supported project schema for writing. If a client cannot read a required field or device, offer an update or
a reference mix and keep its local file protected. Never load and save a lossy subset. If only the render engine
differs, allow compatible editing but disable matched playback. Pin the room version for a take. Upgrade by
checkpointing and starting a new incarnation with consent.

**Presence.** The header lists members, role, colour plus initials, online status, outstanding edits and media
readiness. Thin labelled outlines show selection and a ghost drag at most ten times a second. Expire after five
seconds without updates. No locks. Follow someone's view by choice. Scrolling, zoom, audition solo and the
playhead are private. Use a separate explicit command for a shared mixer solo.

**Listen together** is opt-in transport following, not internet monitoring. A conductor proposes a revision, beat,
loop, sample rate, render version and a future host time. Followers confirm local audio permission, media, renders
and device latency. Estimate host-clock offset and uncertainty from repeated round trips, map to local audio output
time and schedule at least two seconds ahead, longer than worst round trip plus uncertainty and output latency.
Count in after all participating peers are ready. Refuse late starts, offer the next bar. Freeze the listening
revision for the pass and queue accepted edits for the next pass. Compare reported beats once a second. Above
20 ms sustained error offer bar resync with a fade. Leave immediately on local Stop, a sleeping tab or an
interrupted audio context. Different hardware, resampling and clock error preclude a sample-lock promise.
For identical audio use the host's verified bounce.

## Delivery and acceptance

Engineering estimates for one contributor, including tests. External hosting and operational support are separate.

| Step | Size | Gate |
|---|---|---|
| 1. Export selected tracks as an edit file against a named save, import into a copy with preview and one local undo | 1–2 weeks | Two laptops can exchange new tracks by file. Reject wrong bases and list missing media. Useful for solo alternates too |
| 2. Session dispatcher, stable identities, receipts and replay for clip and track gestures | 2–3 weeks | Replay random histories into a second Session with equal saves and plans. Delay unsupported commands |
| 3. Per-author compensation and offline outbox | 2 weeks | Reorder delivery, restart between persist and acknowledgement and verify another author's work survives |
| 4. User-hosted relay, room UI, identity, quotas, reconnection and removal | 3–4 weeks | Two browsers converge, recover after interruption and deny revoked members |
| 5. Resumable sample exchange and readiness | 2–3 weeks | Interrupt a multi-GB transfer on a full disk, resume with bounded memory and compare samples |
| 6. Presence, conductor and version gates | 1–2 weeks | Test two rates, delayed packets, a sleeping phone, denied audio and an older client |

## Failure drills

| Situation | Result to assert |
|---|---|
| Both creators allocate numeric id 42 offline | Distinct persistent ids survive remapping, including every child reference |
| A trimmed victim changes during a drop preview | Ask again with the newly affected interval. No hidden cut |
| Someone edits the tail after my split | My undo cannot remove that tail. Offer recovery on another track |
| A gain is changed away and back before undo | The changed field version blocks blind restoration |
| The track used as a reorder anchor disappeared | Show a fresh choice of position. Never guess an array index |
| A group deletion would orphan a new send or lane | Reject, show the new dependants and require fresh confirmation |
| A tempo edit makes existing recordings overlap | Keep both as local tempo edits do. Only a later placement invokes the winner rule |
| A drag is cancelled while a guest commits | Only the preview vanishes. The confirmed guest edit stays |
| The host crashes after writing and before replying | Retry returns the stored receipt exactly once |
| An event arrives ahead of its predecessor | Buffer within limits and request the gap. Fall back to a checkpoint |
| A week-old outbox names an expired room | Open a fork for comparison. No automatic overwrite |
| An author disconnects halfway through the only upload | Verified chunks remain. Mark missing, block matched playback and resume from that author |
| A client fills its disk | Stop fetching. No acknowledgement of a failed host write |
| A hostile editor submits a sample with impossible frame counts | Refuse before allocation and keep the active song |
| An invite is forwarded before use | The host can reject the unfamiliar identity and invalidate the invite |
| An editor is removed while downloading | Reject further chunks and operations, even on an existing connection |
| A new build introduces an unknown device | Existing clients stay on their version or listen to a bounce |
| A conductor goes offline during playback | Listeners finish locally or stop. Nobody becomes host automatically |
