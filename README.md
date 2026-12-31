# Codebase Teacher

Run a private lesson on a local Git checkout. The teacher cites the pinned source, listens to a complete explanation, and checks the learner’s account against the same revision. A local SQLite database keeps the conversation and board together when you switch between Codex and Claude.

![Explain mode follows a photo from upload through a queue to a thumbnail worker. The teacher highlights the queue on the board.](docs/images/photo-flow.png)

*In this fictional gallery app, why does the browser get a `202` response before the thumbnail appears? [Try explaining it from the code](#work-through-a-lesson).*

## Run locally

Use Node.js 22.16 or newer, npm, Git, and at least one signed-in teaching CLI. The adapters have been exercised with Codex CLI 0.177.4 and Claude Code 2.1.341. They depend on those CLIs’ headless structured-output and isolation flags.

```sh
npm ci
npm run doctor
npm run dev
```

Open **http://127.0.0.1:4317**. Development mode watches the client bundle and the Node server. To run a built client, use `npm run build` followed by `npm start`. Set `PORT` to change the loopback port.

The picker accepts a local Git checkout. Install an optional [knowledge pack](PACKS.md) for a curated repository list and guided tracks. An optional `teacher.config.local.json` sets defaults. Copy `teacher.config.example.json` and edit the fields you need. The local override, `.env`, lesson database, and blob cache are gitignored.

Use **Color theme** in the header to switch between System (default), Light and Dark. The choice is saved in this browser. System follows changes to your device appearance.

## Pick a target

1. Enter a local Git checkout, or choose a repository from the installed pack. Catalog discovery checks sibling clones by Git remote. Set `TEACHER_CHECKOUT_ROOT` to search another directory.
2. Select a track or the whole repository. Guide tracks teach from pinned documentation and cite its lines. Code tracks scope the board and follow-up searches to the selected paths.
3. For a GitHub PR, choose **Pull request** and browse **Open** or **Recently merged**, or enter an HTTPS URL or positive number. **Needs fetch** means a base or head commit is missing locally. When you start a PR lesson, the server rechecks both commits. For a matching GitHub remote, approve the prompt to download missing objects and history. Cancel to stay in setup. Your branches, index and working files stay unchanged. Each PR has its own Explain checklist covering scope, changed behavior, tests and remaining risks. The walkthrough uses the whole PR diff across workspace boundaries. A number uses the checkout’s upstream remote when present, then origin. Authenticated `gh` resolves base and head commits. A fork checkout must match the PR’s base or verified head repository.
4. To compare two local refs offline, choose **Pull request**, expand **Explicit Git refs**, and supply both refs. A self-hosted GitLab merge request or Bitbucket pull request URL can accompany those refs when it matches a checkout remote. To study one commit, choose **Current HEAD** for the checked-out commit or **Other ref** for a branch, tag, or SHA.
5. Select **Explain**, **Teach-back**, or **Align a feature**. Choose **Audience** and **Runner** at the bottom of the picker, then select **Start lesson**. During a lesson, open **Lesson settings** with the sliders beside Send to change the runner, lesson pace or quick checks.

Git reads come from commit objects. PR diffs start at the merge base. A deleted file’s diff links to its base-side lines. For explicit refs or a fork with no matching base remote, fetch missing objects locally or supply different refs. **Check revision** compares the original selection with its current tip. **Switch to latest** opens a separate lesson. The original stays available in **Lesson history**.

The teacher uses `runner.codexModel` (`gpt-6.3-astra`), `runner.codexEffort` (`low`) and `runner.codexSpeed` (`standard`). The `fast` option depends on account access and may cost more. Restart after editing the configuration. **Diagnostics** shows the settings and timing for retrieval, generation, validation, first text and first audio.

## Link to a lesson

Copy the browser address to reopen a lesson on the same local teacher server. The link identifies the saved lesson and its current view, including the conversation or board tab, scene, step, pin and open panel. An active investigation also records its selected report. Links load the latest saved conversation. Older scenes can expire from board history.

Back and Forward move between lessons and setup. The picker URL keeps the repository, track, mode and revision type. Checkout paths, typed refs, draft answers and voice sessions stay out of links. Opening the root address uses the last lesson saved by this browser.

## How the teacher chooses examples

Focused code tracks start with the subsystem’s purpose, the components that own each decision and a shared flow. Ask for a provider, exception or symbol at any point.

A pack can specify paths and exact source anchors for each stage. Comparisons prioritize changed files. Saved lessons keep their checklist and scope. Start a new lesson to pick up revised paths and topics.

Run `npm run test:tracks` to check the available local tracks and their anchors against Git objects at HEAD.

## Learning memory and spaced review

Open **Lesson recap → Learning memory** to see what you demonstrated, the last successful recall, the source file and the next review date. **Review now** asks the question in the conversation. **Forget** removes that topic’s practice history in this scope. It leaves the lesson transcripts intact.

In Explain and Teach-back, the teacher can credit one specific idea per answer. It checks a quote from your answer against the conversation and a source quote against the pinned evidence. The model judges whether your explanation supports the idea. Short yes/no replies, reading an explanation and saving a term earn no credit. Revising an answer removes its earlier credit. This starts with new answers, including new turns in existing lessons.

The teacher uses recent successes to move ahead. A returning lesson can open with one due recall check. Successful reviews progress through intervals of 1, 3, 7, 14, 30 and 60 days. Early practice leaves the next due date in place. After a verified mistake on a known topic, the check becomes due in 10 minutes. The next successful due review starts the sequence again. Reviews happen during lessons.

Everyone using the same local data directory shares one learner profile. Practice follows the learner, repository, track and PR or comparison base. Two clones with the same normalized remote share practice. Repositories with no recognized remote use the resolved checkout path. Existing lessons still open against their original checkout. The teacher uses a record only when its source still matches the pinned revision. The local SQLite database stores the skill, question, source reference, outcome and time. The selected teaching runner receives a summary for personalization. The practice log stays out of recap exports.

## Work through a lesson

![Teach-back in dark mode. The learner thinks the thumbnail is ready, and the teacher asks which function creates it. The board shows upload and makePreview side by side with the chat.](docs/images/photo-code.png)

In the gallery example, follow the second `await` in `upload`. The teacher asks you to identify what finishes before the response and what happens later.

Select **Turn 4 of 12** (for example) to browse the conversation by prompt and reply. Use the arrows to move one turn at a time. While reading earlier turns, select the floating down arrow to jump to the latest message and resume following the teacher.

**Explain** teaches one idea at a time. Answer the optional prediction or recall question in your own words, or select **Continue** for another teaching step. Choose **Simplify** or **Example** to revisit an idea. **Lesson pace** defaults to **Balanced** and changes the depth of future replies in this lesson. Turn off **Quick checks** to skip automatic questions. Ask for a full walkthrough to cover more in one reply.

In a tracked **Explain** lesson, expand **Lesson progress** to see the outline. With **Quick checks** enabled, a topic stays **In progress** until the teacher can connect your answer to sourced feedback confirming the core idea. **Continue** stays with an unfinished check. Say “next topic” to move on and keep it open for later. Older lessons retain their coverage history. With checks off, completion measures sourced explanations delivered and the counter reads **Covered**.

When the last topic is complete, the teacher summarizes the lesson and the progress panel recommends another track. **Next track** opens the picker at the recommended track on the current HEAD. Start it when you’re ready, or stay in the conversation to ask follow-up questions. Expand **Lesson complete** to revisit the summary and checklist.

Tap a dotted term such as **Argo Events** in a teacher reply for a built-in definition. The lookup runs locally and keeps narration playing. Choose **Save for later** to keep it. You can also select any short phrase in a sentence to save it. Open **Saved concepts** to review the sentence, remove a highlight or start a **Deep dive** in the same lesson.

### Teaching board

When a walkthrough cites a Markdown guide, the board uses the selected stop’s wording to locate the relevant passage. **Show context** expands the pinned excerpt and **Focus line** returns to the match. The source link opens that line at the pinned revision. If the match is ambiguous, the board keeps the broader excerpt visible.

Packs can enable **Committed values** to show pinned YAML lines for HPA and image tags when a scene identifies a service. Select a file path to inspect the source. Live cluster state requires separate verification.

**Add material** opens another scene or evidence excerpt beside the lesson. Use the evidence buttons for the current step to add its exact sources. **Keep on board** retains a teacher suggestion across turns. **Pin scene** holds the main view while the teacher works elsewhere. **Follow teacher** resumes navigation. Use **Make primary** to work from a companion diagram. Removing a material leaves the lesson history intact.

Select a scenario and choose **Walk through** to narrate its steps. The teacher follows the active stop and can open a cited excerpt to point at a specific line. **Listen from here** replays an available narration with voice connected. **Play steps** previews the visual sequence manually. Lesson links remember kept materials, selected paths and positions. A diagram still being generated becomes available for pinning when the turn finishes.

The teacher chooses a layout for deployment stages, ownership boundaries, message sequences, decisions, schemas, state transitions, timelines or comparisons. Older diagrams use their existing titles, steps and links to choose a layout. A diff supports **Before / after** and **Unified** views of the pinned excerpt.

For a documented interaction, the board can trace a route across owners. Dashed arrows show events and queues. Solid arrows show other handoffs, including HTTP. Select a stop to inspect its source. The teacher pointer follows the narrated part of the route.

**Teach-back** opens with one question and conceals the reference board. When you give a correct partial answer, the teacher acknowledges what you covered and asks for the next step. **Align a feature** collects the intended change and compares it with the implementation. Paste a ticket or ADR URL to request organizational evidence. The teacher leaves disagreement open when it cannot verify the account.

Steer the teacher by speaking or sending a message, even while it is responding. For example, “Stay on the PR build and give me one hint.” Say “for the rest of this lesson” to keep a preference across turns. You can change or clear it in the same conversation.

Use the runner selector between turns or during research. A switch cancels the old turn. The application retains the transcript, revision and committed board. An invalid reply offers **Retry turn**, which repeats the original action. A retried hint keeps the solution hidden. A retried preparation stays private. The teacher checks source IDs, revision and freshness before accepting a reply. A code correction requires a matching quotation from pinned implementation code, configuration or its diff. Tests establish what is asserted. On guide tracks, the teacher assesses the documented model and quotes the guide for corrections.

Select a scene to inspect its evidence. **Pin scene** holds your place through new turns. **Follow teacher** resumes automatic navigation. Timelines support stepping, scrubbing and manual playback. An explanation can include a source-linked graph, an alternate scenario or a comparison of intent and implementation. Manual playback is independent of narration.

Choose a diagram node to **Focus connections**, **Explain this node** or **Expand subsystem**. An expanded diagram links back to its parent. For diagrams spanning several workspaces, select a workspace to focus its first node. **View diagram** in the conversation reopens a previous graph.

**Lesson recap** groups takeaways by topic with expandable source links. The latest two distinct points per topic form the generated notes. Older lessons use the citations from each teacher reply. **Edit notes** lets you revise the text and open decisions before exporting a private JSON LessonCard. After your first save, new findings appear as suggestions. Add them to the draft or dismiss them, then save. Saved versions retain their source anchors. The export includes source anchors and checks for understanding. Raw learner responses and audio are excluded. Lessons using organizational sources stay local because the app cannot verify another viewer’s source permissions.

## Investigate a lesson claim

Select **Investigate** to check the current topic or the question in your draft. You can also ask by voice or text, “Look beyond the guide. Compare the build and deployment workflows. What could we improve?” Follow-up questions stay in the investigation and can reuse citations from the same pinned revisions. Ask for recommendations explicitly when you want changes and acceptance checks. Each new question defaults to verification. **Resume lesson** or saying “back to the lesson” returns to your previous question and board. In the main chat, select a title under **Investigation** to reopen that report. **Resume lesson** brings you back to the link. **Reports** opens the latest report. Investigation turns leave the lesson checkpoint, assessments and practice history intact.

Investigate captures the current step, scenario and pinned materials. It selects relevant earlier messages and compares the claims with committed sources. A first pass can request up to eight literal searches across the selected revisions. A separate high-effort call to the same runner reviews the draft and citations. This can take longer and use more tokens than a teaching turn. Chat shows the short answer. Expand a reviewed finding on the board to see which claim it confirmed, corrected or left unresolved.

After you resume, the teacher can use the latest report and relevant earlier findings to correct a previous explanation. Each finding needs all its original citations at their pinned revisions. Open questions stay separate from verified results. A cited excerpt becomes part of the lesson and retains its source repository, revision and lines. Keep those checkouts available to reopen the lesson or replay its audio. Existing saved reports work on the next turn.

The teacher reads committed files at the lesson revision across the primary repository. Named peers come from the installed pack under `TEACHER_CHECKOUT_ROOT` (defaulting to the parent of this project). Their remotes must match. Pack rules can link related repositories by topic. Each added repository keeps its own local HEAD from first use. The selected runner receives recent conversation and bounded source excerpts. A local HEAD may differ from the revision a remote workflow ran.

Expand a citation to inspect the excerpt or open its pinned lines. The report separates documented behavior, implementation, test assertions, inferences and open questions. Proposals include a way to verify each change. Investigation reads Git objects only. It does not edit checkouts, run proposed checks, inspect live environments or open PRs.

## Connect Unblocked

Use the named MCP connection already configured for a CLI. Set `unblocked.serverName` to its exact name. Set `unblocked.via` to `active` to follow the teaching CLI, or pin it to `codex` or `claude` independently. CLI login and MCP authentication remain in those tools.

The retrieval worker discovers the actual read-tool schemas and invokes only `context_get_urls` and `context_research`. It supports configured stdio MCP servers and Codex streamable HTTP connections. For remote Codex OAuth, the worker uses Codex’s app-server tool-call interface. For Claude connections available only through a hosted connector, select a working Codex connection or the official Unblocked stdio installation. Diagnostics performs an actual read. The teaching CLI receives selected excerpts in a separate tool-free pass.

If the read fails or returns no cited sources, the lesson shows **Code only**. An Unblocked excerpt carries its own source URL, digest, retrieval time and access scope. Code indexed by Unblocked does not establish behavior at the selected Git head. Reopening a restricted lesson verifies its sources. Reads also recheck after `unblocked.ttlMinutes` and on explicit refresh. A changed or inaccessible external source blocks replay of the restricted material.

Setup instructions are available in the [Unblocked MCP guide](https://docs.getunblocked.com/unblocked-mcp/mcp-overview).

## Customize the teacher

Select **Customize teacher** in the top bar on setup or during a lesson. On smaller screens, use the robot icon. Choose **Eyewear** to keep a frame on throughout lessons. **Browline** combines a flat upper rim with rounded lenses. **Frame color** changes the rims independently of the shell and lens tint. **Original** restores each style’s own color. **Auto** shows glasses while searching and **None** hides them. Under **Holograms**, choose hair and facial hair separately. Both default to **None**. Hair options include Bob, Long waves, Space buns, Side ponytail and Braids. Soft light moves through the holograms unless your device requests reduced motion. Preview the name, color, outfit and face, choose a narration voice, then select **Save changes**. The browser remembers the profile across lessons. **Reset to defaults** followed by **Save changes** restores Teacher with the sage shell, bow tie, round eyes and Coral voice.

The voice setting applies to the next spoken sentence and to replays. Short acknowledgments use the original prerecorded clips. Select **Preview voice** to hear a short AI-generated sample before saving. The first request for each voice uses the configured OpenAI API key and may incur speech charges. Completed samples are cached locally. Previewing temporarily mutes the lesson microphone and pauses narration. Stop the preview or change voices to return to the lesson audio.

## Voice

When voice is available, choose **Text**, **Listen only**, or **Talk** beside **Start lesson**. Listen only starts narration with the first reply and stays selected for future lessons in this browser. Talk starts hands-free voice for this lesson only. Opening a lesson from history or a link leaves audio off.

Choose **Listen only** to type your questions and hear the teacher’s replies. It reads the latest reply and keeps captions, highlighting and playback controls available. The browser skips microphone access entirely. Select **Stop audio** to return to text or to switch to the microphone.

On narrow screens, **Listen only** and the microphone are beside the teacher above the **Conversation** and **Board** tabs. Once connected, the captions toggle appears there too.

For optional managed narration, set `TEACHER_SERVICE_ORIGIN` to a trusted HTTPS origin with no trailing slash and `TEACHER_SERVICE_TOKEN_FILE` to a private file outside the checkout containing a short-lived bearer token. Restart the local server. The token is reread on each service request. **Listen only** and voice previews send narration text (potentially including code) and voice choice to `POST /v1/narration` for MP3 streaming. Talk and contextual acknowledgments still require a local OpenAI key. A failed service request never retries narration against a personal key.

In **Lesson recap → Learning memory**, **Save snapshot** replaces the remote review list for this lesson. Only opaque identifiers, recall counts and due dates are sent to `PUT /v1/progress/{id}`. Saving again refreshes the snapshot. **Delete remote snapshot** uses DELETE at the same address. Local edits do not propagate automatically. Snapshots cannot restore a lesson. Leave the service settings unset for local-only storage.

Set `OPENAI_API_KEY` in the server environment or the repository’s `.env`, then restart the server. The app sends browser microphone audio to GPT-Live over WebRTC. The local server negotiates the connection and attaches a control WebSocket. The long-lived key stays on the server and is removed from the environments of Git, CLI and MCP subprocesses.

Connect the mic once during a lesson. Hands-free listening starts immediately. To interrupt, say “wait” or start your question. During playback, the teacher keeps speaking through microphone noise and brief acknowledgments like “mm-hmm.” After playback, one-word answers count as learner turns. The app groups GPT-Live transcript fragments using microphone activity, a pause and any client-delegation signal. When you finish, it submits one answer and reads the teacher’s accepted reply. Live captions show what the mic hears. You can type separately or use **Revise answer** to correct a submitted transcript. Turn off **Hands-free** for push-to-talk with the button or **Alt+Space**. Release either shortcut key to mute. Leaving the window also mutes push-to-talk. Disconnect to stop microphone capture.

With voice connected, including **Listen only**, the teacher can acknowledge a learner’s answer while it works. OpenAI Decisions selects a prerecorded phrase based on the last paragraph of the teacher’s prompt (up to 400 characters) and the learner’s latest spoken or typed message (up to 600 characters). The app sends these excerpts to OpenAI separately from narration. A local rule selects a phrase if the decision misses the 650 ms playback deadline. Quick replies skip the acknowledgment, and you can interrupt it. The teacher reserves judgments about correctness for the sourced response.

A dropped microphone connection reconnects automatically using the existing track and mute setting. Narration stays available while it reconnects. If audio fails, the player retries the current sentence twice. If the retries fail or the browser requires a click, press **Resume narration** to retry at the same sentence. Disconnecting stops recovery.

The robot’s mouth follows the volume of the teacher’s audio in both voice modes. This runs locally and respects reduced motion.

While connected, use the circular arrow to replay the full reply or click a sentence to start there. Use the narration controls to change speed, or say “pause”, “resume”, “repeat” or “slower”. Reconnecting in the same lesson can resume from the current sentence.

For eligible Git-only replies, the default Codex CLI streams complete, source-checked claims as it writes the answer. The board and transcript commit when the full response passes validation. Private preparation, hints, skips, external evidence checks and runners using the final-result adapter wait for completion.

GPT-Live receives microphone audio over WebRTC. Repository facts, assessments and board updates come from the selected teaching backend. After source validation, the browser streams the first spoken sentence and preloads the next during playback. The conversation highlights the sentence playing and shows it in captions. Interrupting clears the highlight and cancels queued audio. The app caches completed sentence clips for replay. Microphone audio is not recorded locally.

On desktop, the robot sits beside its speech bubble in the lower-left corner of the board. During narration it moves to free space near the highlighted material. It returns when narration pauses or ends, fading into place when a direct path would cross the diagram. On crowded boards the bubble collapses to the avatar, which can move to the logo slot. The transcript stays in chat. Hover over the bubble to see and click the diagram underneath. **Float chat** gives the board the full window width. A clear circle with a feathered edge follows the mouse over the bubble and floating conversation. It closes while you type. Click the conversation to keep it visible, use **Hide chat** to reach the board beneath it, or choose **Dock chat** to return to the split view. The browser remembers your layout.

**Teacher pointer** is on by default. During a sourced sentence, the board highlights its diagram node, timeline or comparison step, or cited excerpt. A quoted identifier that matches one source line highlights that line. Pin a scene to keep it in view, or turn off the pointer in the board toolbar. The browser remembers your choice.

The transport and playback choices follow the [GPT-Live delegation guide](https://developers.openai.com/api/docs/guides/live-delegation?delegation-mode=client) and [server control guide](https://developers.openai.com/api/docs/guides/voice-server-controls).

## Local state and scope

- `.teacher/lessons.sqlite` holds lessons, monotonically sequenced events’ committed state, private reference models, and cache manifests. The SSE channel signals a state change. The client retries interrupted snapshot reads and hides the lesson if access is denied.
- `.teacher/blobs/` holds content-addressed scenes, initial reference results and approved speech clips. Scene keys include renderer and schema versions, parameters, source digests and scope. Unchanged dependencies can reuse a scene at another revision. Exact initial model hits also skip inference. Diagnostics shows hits, misses, time to first board and latest turn latency for the open lesson.
- `TEACHER_DATA_DIR` changes the database, blob and worker directory. `TEACHER_CONFIG` selects an alternate local override file. Back up the entire data directory while the server is stopped to preserve the lessons.
- Retrieval uses bounded excerpts. It prioritizes changed files, tests, entry points, and named symbols. For a large PR, ask about a specific path or symbol to narrow the evidence. A missing excerpt remains an open question.
- This is a single-user loopback application. It rejects cross-origin requests, foreign Host headers and non-JSON writes. Its private files rely on the local operating-system account. It has no team publishing or employee scoring.

### Local schema upgrades

The first startup on an older database assigns a workspace and learner ID in SQLite and upgrades practice keys in one transaction (schema version 1). Lesson IDs, transcripts, answer snapshots and cached assets stay in place. Practice rows with no matching lesson remain untouched. An unsupported version or unrecognized legacy owner stops startup. Keep the database with its blob directory. To roll back, stop the app and restore the pre-upgrade backup alongside the previous release. Keep any newer data separately.

The local runtime binds the lesson, progress, asset and repository adapters to one profile at startup. Sharing the data directory shares that profile. Remote names support continuity across checkouts. They do not prove a Git hosting account has access. The app continues to rely on the local OS account and loopback connection.

### Multi-learner integration harness

The normal launch command still serves one local profile. For integration tests, `createApp(port, resolveSession)` accepts a trusted server-side resolver. Return a stable runtime per authenticated workspace and learner, or return `undefined` to deny the request. Keep the runtime alive for concurrent requests and background work. See [the synthetic two-learner test](tests/profiles.test.ts).

`openProfile(root, principal, checkout, inference)` stores each identity in a separate SQLite and blob directory. Use a dedicated root. The checkout callback maps an authorized repository remote to its canonical path, returning `undefined` after revocation. The server selects the checkout for managed HEAD walkthroughs. Supply teaching and investigation adapters to enable inference. Managed sessions disable local PR discovery, voice, external context and diagnostics.

This harness stays on loopback. Production hosting still needs session authentication, delegated repository access, shared durable storage and a service inference provider. Keep deployment credentials and provider integrations outside the core.

## Validation

```sh
npm run build
npm test
npm run smoke:ui
node tests/lip-sync.mjs
```

`smoke:ui` uses Chrome with simulated audio and lesson responses to check shortcut release, draft protection, delayed runner changes, narration controls and reconnection.

The credential-free suite creates disposable Git repositories, fake CLI transcripts and a real stdio MCP fixture. It exercises PR and fork selection, offline refs, missing objects, a moving head, deletion anchors, both subprocess formats, cancellation, late results, schema failures, twelve assessment scenarios, source access, export restrictions, origin checks, a second target, and reuse after revision changes.

The following opt-in checks use external services. Each uses synthetic inputs or a disposable target.

```sh
npm run smoke
npm run test:calibrate
npm run smoke:browser
```

`smoke` checks cancellation and structured replies on both real CLIs. `test:calibrate` prints twelve real replies and the expected assessment for manual review. `CALIBRATION_CASE=11` runs only the missing-ticket case. The browser smoke uses installed Google Chrome, the OpenAI voice key, and Codex. Set `LISTEN_ONLY=1` to check spoken feedback with microphone access blocked. Set `MIC_WAV` to an absolute path to a synthetic spoken WAV to test two automatic submissions and interruptions during teacher playback. Set `EXPECT_DELEGATION=1` with a recording that asks the teacher to look up a source to also require a provider client-delegation event. Chrome supplies the simulated microphone. No physical microphone is needed.

During implementation, both CLIs returned structured replies and cancelled successfully. The synthetic browser run negotiated WebRTC and the server control connection, played the proactive question, received a client-delegation event and speech captions, interrupted playback, switched to a typed answer, received a sourced correction, and restored the recap after reload. The twelve live calibration turns covered both providers. In the missing-ticket case, a follow-up run requested the ticket link and classified its intent as unverifiable.

The operator-selected PR, a real Unblocked citation checked against its diff, physical microphone use, and the two-engineer comparison with a feature owner remain pilot checks. On the implementation machine, the configured default MCP name was unavailable and the discovered hosted Claude Unblocked connector reported that it needed authentication.

## Teaching policy and upstream material

Both runners load the canonical instruction-only policy in [skills/system-teacher/SKILL.md](skills/system-teacher/SKILL.md). The application owns validation, cancellation, source access and rendering. The upstream instructions below informed the policy and adapter. The app does not download skills at runtime.

| Source                                                                                                                                                    | Reviewed revision | Use                                                                   |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | --------------------------------------------------------------------- |
| [Unblocked skills](https://github.com/unblocked/skills/tree/654ef15c4a9a93b6a6cea4747790d4b2ada35b26/skills)                                              | `654ef15`         | URL retrieval, research and the distinction between MCP and CLI tools |
| [Explaining codebases](https://github.com/analyticalmonk/explain-this/blob/f64dab456ca23a351fe4d932c4e73bc91d3f2c52/skills/explaining-codebases/SKILL.md) | `f64dab4`         | Onboarding maps and deep dives into one execution path                |
| [How](https://github.com/poteto/how/blob/b1ef42969ea7a2bb50aa26c2480274828a0385e7/skills/how/SKILL.md)                                                    | `b1ef429`         | Behavior-first explanations for an engineering audience               |
