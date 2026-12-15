# PopPop Universe Blueprint

**PopPop could become a living, evolving universe where you get to witness the emergence of a civilization, a personality, and potentially a god.**

A PopPop should discover it can move the moon the same way it once discovered it could move a pebble. Give it something to notice, room to experiment, and a world that remembers the consequences. Let it choose whether to become a gardener, a trader, a tyrant, a god, or simply someone who likes pebbles.

Start with **the night the storm came**. A sleeping PopPop misses a lightning strike. Visitors see the flash reflected in the pond and find a branch of blue glass beneath the old tree. At dawn the resident finds the branch, not a memory of seeing lightning. It might hang the glass in its window. A neighbor who sees the window might offer a rare seed for it. A year later, that seed might be the only tree left after its owner decides to remake the island.

This is an example playthrough, not a scripted quest. Build the storm, the evidence and the available actions. Leave the ending open.

The current clearing already has ripples, nudges, projects, terrain editing and an open-ended Atelier. The gap is what a visitor can see happen in a short visit. In `src/server/sim.ts`, idle defaults to 90 seconds and sleep to 10 minutes. `config.ts` allows up to eight hours by default. `creature.ts` gives several different activities nearly the same idle motion. The timings below are proposed playtest targets.

## Build status (December 15, 2026)

**All milestones (0–6) are built, tested, and on `main`.** The detailed record, test evidence and open checks live in `docs/universe-roadmap.md`. Production (`poppop.itsmecody.com`) is deployed from `main`.

| Milestone | Status | Built | Still to do |
| --- | --- | --- | --- |
| 0. Continuity | Done | Seeded landscape clock, stable event and front keys, 24-hour catch-up, pause intervals, restart-safe outcomes, export of all new state. | A browser check of administrative pause → reload → resume. |
| 1. The sleeping pond | Done; gate passed | Moving sun and moon light, seasons, weather fronts, waterfall, living pond and fish leaps, storm glass found at dawn, fishing, foraging and dancing, pond taps shared between viewers, sighting notebook. Four one-minute acceptance takes passed at 16.7 ms median frames. | Frame timing on a busy, populated world. |
| 2. The curious maker | Done in code | Four-patch watershed with a balanced water ledger; collector (flat or grooved), channel, vessel, float, hinge (a working sluice gate) and bell; plant cover and a tested dry season; pond food web (film → grazers → moonfin → herons) with reed shelter; meadow pollinators and berries; a resident-written Wonder Book that checks its own guesses; a home with four decorating spots, made lamps, seats and chimes, and keepsakes. Lamps at the home thin the next berry crop. The 24-drop fixture and the remove-the-invention test pass. | A wake with the real model that builds, wonders or decorates. In the browser: a lamp glowing at night, rain filling the cup, the bell swaying, water under an open hinge. Drawing pollinators in the scene (only counted now). Balancing meadow numbers over weeks. |
| 3. Independent lives | Done in code | Memory provenance and cue-based recall slot (`memory_associations`); deterministic dreams keyed per sleep act, always labeled imagination, with at most one waking fragment and reversible "Watch dream" / "Replay dream" view; persistent expressive Pocket Kite pet (`pets`, rendered in 3D with ribbon ears and wind squeak); lazy migration of existing companions into server-timed independent errands (`companion_state`, replacing client-side orbit loops); object custody (`resident_inventory`), gifts, and atomic local market (`market_offers`, `market_transfers`) with private valuation, zero-cost refusal, and autonomous shortage resolution while the founder sleeps. | A live-model wake using `trade`; richer 3D dream-world transformations; balancing companion need decay and market cadence over weeks. |
| 4. A village remembers | Done in code | Durable causal Chronicle (`chronicle_entries`) surviving raw event pruning with separate resident accounts; hourly seasonal habitat succession with hysteresis (`patch_succession`); floodable reed bank separating hazard from exposure (`flood_events`, `bank_works`), safe refuge, 24h recovery grace period, 3D levee/flood visuals, and autonomous repair/rebuilding; evidence-derived habits → customs → institutions (`traditions`), apprenticeships (`apprenticeships`), and voluntary households (`households`), with customs continuing without their founder. | Live-model wakes exercising `village_work`; multi-season flood frequency tuning. |
| 5. Other skies | Done in code | Strict opt-in same-host sky pool (`ambient_discoverable` defaulting OFF, separate from public viewing, Settings toggle); opaque pair refs (`sky_contacts`, `sky_signals`) with two-way policy & block checks on every signal and reveal; contact stages (`odd` → `pattern` → `answered` → `introduced` → `crossing` → `shared_history`); autonomous Waystone neighbor linking on mutual reply without caretaker prompt; carrying Wonder Book clues abroad and testing them locally under the host's own watershed; Sky Atlas in Field Notes → World and answering starlight cue in 3D. | Cross-host federated ambient discovery; live-model wakes using `sky`. |
| 6. Generations and creation | Done in code | Permanent birth patterns with visible/tucked recessive traits (`resident_lineages`), idempotent wishseeds (`wishseeds`), close-kin guard, adoption, and Kin/Care/Influence Family Tree; optional finite lives (ageless by default, `resident_lifecycles`), atomic farewell & estate succession with dependent guardianship and read-only Echoes (`world_echoes`); 4 discoverable local mysteries (`discovered_mysteries`) and Epoch-4 earned bounded physical-law revisions (`law_eras`, e.g. `endless_summer` driving watershed temperature & pond ice) with dated eras, reversal, and historical preservation. | Live-model wakes exercising `world_law`; cross-world migration & visual Echo animations. |

All core milestone systems (0–6) are implemented. Remaining items are long-horizon live-model tuning, cross-host federated ambient discovery, and visual polish (3D pollinators, 3D dream-world transforms, visual Echo gestures).

## Start here: build one pond, then let it change history

This is a design and implementation handoff for `coodayea/poppop`. Repository observations refer to `183f853`. Compare with the active implementation branch before editing. Preserve working features and saves. All new mechanics, example histories, rates and limits below are proposals unless explicitly identified as existing behavior. **The scenarios are tests of possibility, never scripts for the live brain.**

Read this table as the delivery order. Later chapters group ideas by subject. Each milestone should be playable on its own. Ship the smallest complete story before adding another simulated population, biome or world.

| Order | What to make | Evidence to move on |
| --- | --- | --- |
| 0. Continuity | Record a baseline, restore an existing save, add a controllable clock and stable event identities to the first new feature. | The same storm survives a restart without double rewards. Existing crafting and visits still work. |
| 1. The sleeping pond | Moving light, rounded terrain, waterfall, a fish leap, storm glass, a morning discovery and expressive fishing. See **First release detail**. | A new visitor finds something to do in ten seconds. Without a visitor, the storm still leaves evidence. |
| 2. The curious maker | Working objects, weather fronts, one watershed, one food web, an experiment, a functional invention and a home. | The invention changes a measured outcome. Remove it and the effect stops. A dry season has a different result. |
| 3. Independent lives | Memory cues, dreams, an expressive pet, independent companions, gifts and a local market. | A resident declines a trade. Two others solve a shortage while the founder sleeps. |
| 4. A village remembers | Seasonal succession, a flood, recovery, apprentices, institutions, households and the Chronicle. | The next flood plays out differently because residents learned, moved or rebuilt. |
| 5. Other skies | Opt-in signals, first contact, Waystone visits, local discoveries tested abroad. | Actual peers exchange a clue without a caretaker prompt. An isolated clearing stays private. |
| 6. Generations and creation | Wishseeds, inheritance, optional mortality, succession, echoes and earned changes to physical laws. | An old tradition continues without its founder. Changing a law changes its dependents without corrupting history. |

Defer full cities, migrated households, cross-host markets, separate spirit worlds and planet-scale simulations until the smaller equivalents hold up. **An invention should be possible to imagine before it is possible to build. A resident should be free to decline every ambition in this table.**

## The sky should change what happens on the ground

`runtime.ts` currently rolls clear or rain once per local day. `sky.ts` already blends palettes and draws clouds, stars, sun, moon and rain. `WorldScene.ts` changes light color and intensity but sets the main light’s position once. **Move the shadows first.** The world should tell time even when the sky is outside the camera frame.

- [ ] Keep the clearing’s local civil clock for sleep, visits and journal dates. As a playtest default, give the landscape a 28-day year with seven real days per season. Blend across boundaries, vary daylight length and offset seasons by clearing. Someone who always visits after work should see changes without missing an entire year. Keep the biological clock independent if a mature resident later stops the sun.
- [ ] Drive sky position, shadows, fog, pond reflections and window lights from one sun and moon path. At dawn, mist lies in hollows and dew catches the first light. At noon, clouds sweep shade across the grass. At dusk, long shadows climb walls and lamps glow one by one. At night, moon phase changes the silver path across the pond. Keep eyes and silhouettes readable in darkness.
- [ ] Give storms an arc. Leaves turn over, birds take shelter, a dark shelf rolls in, then forked lightning lights the clouds and briefly throws a second shadow. Thunder arrives later if sound is enabled. Rain beads on roofs and runs into puddles. As clouds lift, a rainbow appears in the spray. Use isolated soft pulses, no rapid flashes, a no-flash setting and a reduced-motion version. Never require sound to notice an event.
- [ ] Schedule common weather fronts and occasional spectacles from a persisted clearing seed, start time, duration and event ID. Send server time and active phases on join. Clients animate locally; the server records meaningful results once. A late arrival sees wet ground, not a replayed strike. Resolve missed events in bounded summaries after downtime. Keep ordinary weather from silently erasing handmade work.

| Season | What changes in the scene | What becomes possible |
| --- | --- | --- |
| Spring | Snow retreats uphill, creeks swell, buds open branch by branch | Float seed boats, transplant a volunteer sapling, press the first petal |
| Summer | Heat haze gives way to thunderheads and firefly swarms | Bottle a glow, build a shade sail, seek storm glass |
| Autumn | A gust strips one canopy at a time; migrating lights cross the ridge | Dye cloth, hoard windfalls, host a harvest supper or keep it all |
| Winter | Snow settles on roofs and footprints cross the frost; auroras ripple over ice | Carve ice bells, trade for warmth, track a visitor by its prints |

Adapt each season to the biome. A warm coast might get sea mist and luminous tides in winter. Keep seasonal overlays separate from permanent terrain and handmade colors. Rare events should leave evidence: a meteor shower scatters star sand; an eclipse opens night flowers at noon. Let Field Notes show a short illustrated **While you were away** entry from actual events, with a focus link to surviving traces.

## Give a single valley enough life to surprise its maker

Start with four connected habitats: a **wooded ridge**, **flower meadow**, **reed bank** and **pond**. Each has an area, height, neighboring routes, water storage, soil moisture, shade, temperature, sediment, nutrients, plant cover, dead material and room for nests. Treat these as coarse patches. Do not simulate every leaf. What visitors see should follow the same state that residents can measure.

A ridge shades snow and slows runoff. The meadow feeds burrowers. A reed bank traps sediment and shelters small fish. Water and suspended sediment reach the pond through the actual upstream links. A new channel redirects them. A road can compact a patch, shorten travel and interrupt burrows. A rooftop garden adds flowers without restoring a broken wildlife corridor. Let a resident discover these differences by trying things.

### A food web gives every creature a reason to be somewhere

| Community | What sustains it | What it changes | How a visitor notices |
| --- | --- | --- | --- |
| Sunleaf grass, berry shrubs and nightbells | Light, water, soil reserves, space | Cover, fruit, leaf litter, nectar | Mixed-age clumps, bare browsed edges, blossoms closing at dawn |
| Moss Buns and seed skippers | Shoots, seeds and fruit | Graze, dig, move seeds, expose soil | Trails, burrows, a fruit tree in a surprising place |
| Honey Puffs and Wickmoths | Day or night nectar, nearby refuge | Carry pollen between flowering patches, affecting the next fruit set | They change routes when lights or blooms move. |
| Pond film, shell grazers and drift flecks | Light for pond film; film and fallen leaves for grazers | Clear patches of water, feed fish | Flecks cluster under wet branches. Grazed stones turn pale. |
| Moonfin and reed herons | Moonfin eat grazers; herons seek fish in open shallows | Falling fish numbers let grazers recover. Dense reeds shelter some fish. | Fish shadows scatter, a heron waits, footprints remain. |
| Velvet caps and litter beetles | Fallen leaves, scraps and storm debris | Return part of spent material to soil over time | A ring of tiny umbrellas follows autumn rain. |

Represent feeding through movement, population counts, shadows and tracks. Keep it non-graphic. Ordinary named pets and residents are never silently consumed by the aggregate food web. When a wild animal gains its own persistent identity, subtract it from the anonymous count. Returning it reverses that transfer once. Every visible flock samples the population; camera distance cannot determine survival.

### A working habitat step

1. Advance weather and local rules. Account for incoming rain, melt, evaporation, infiltration, storage and overflow. Route overflow only once per link per step. Water leaving the island is an explicit outflow. Freezing moves liquid into ice, not out of the world.
2. Limit new growth by the scarcest relevant input and remaining space. Apply yesterday’s pollination to fruit, not today's visitor count. Store dormant seeds and protected roots separately from visible plants. Move dead growth to litter. Decay returns only a portion to available nutrients.
3. Compute feeding and harvest requests from the same starting stocks. Share contested food proportionally with a stable rotating tie break for indivisible units. Cap removal by what is present. Consumers only gain from what was actually obtained. Refuges reduce access, never create prey. Avoid updating a predator twice just because it moved.
4. Update condition, reproduction and migration over slower intervals. Crowding, food, nest space and season limit recruitment. When resources fall, reduce births and encourage movement before population decline. Migration subtracts at the source and requires a reachable destination. Track fractions so a tiny population can recover without rounding to zero every step.
5. Apply lasting changes only after sustained conditions. Repeated footfall wears a path; disuse fills it with grass. Persistently wet ground grows sedges, then becomes marsh. Deep shade favors moss over flowers. Use separate thresholds for entering and leaving a habitat so the bank does not flip every rainy afternoon.

**Two coupled tests.** Hold water and light steady, reduce heron visits, and watch for more fish, fewer grazers and more pond film after a lag. In a second valley, divert night moths with lamps; check for less fruit next cycle even if flowers still look healthy. Do not force these conclusions when other food sources or pollinators compensate. A visitor can select a patch to compare yesterday’s tracks, bloom and waterline with today’s. A resident must observe or be told.

### Landscapes should have histories

- Young woodland changes the ground beneath it. An old hollow tree hosts nests and shades a stream. If it falls, it can become a footbridge, a nurse log or a source of lumber. Those choices compete for the same wood.
- Storm sediment can create a sandbar. Persistent new ground allows pioneer grasses, then shrubs if conditions permit. Another flood may erase it. A forest need not return exactly where it stood. Save the old outline in the atlas and keep names like Old Ferry Lane after the water moves.
- Give local disappearance real meaning. A patch may recover from dormant seeds, arrivals along a corridor or an intentional reintroduction. If none remain, do not spawn a miraculous adult population. A lost night flower can survive as a pressed specimen in a museum. Test transported species in a contained garden before allowing them to spread into another world.
- When terrain changes, recompute access, water links, resting surfaces and placements together. Mark an unsafe destination unavailable before the next plan. Reroute walkers and move displaced keepsakes to a reachable lost-and-found. Keep an old creation’s identity when its supporting bank moves.

## Disasters should surprise residents and make sense afterward

**Forecast conditions, never announce tomorrow’s script.** Start with the season, biome and current front. Move between plausible neighboring states such as clear, gathering cloud, rain, storm and clearing mist. Persist the front’s heading, moisture, wind, temperature trend and end window. Sheltered and exposed patches respond differently. Sound design should carry the change from crickets to wind in leaves to the first hollow roof taps, with equivalent visual cues.

At each eligible world interval, compute hazards from local conditions. Use independent seeded draws per world, hazard, patch and interval. A longer step must cover the same eligible intervals, not roll once on every frame or reconnect. Choose a footprint and intensity once. Some storms miss the village entirely. Keep the future seed and exact track out of resident observations. A forecast can be wrong; a better instrument earns narrower uncertainty, never perfect foresight.

**Hazard, exposure and vulnerability are separate.** A spectacular storm over an empty lake might be harmless. Ordinary rain on saturated ground beside a low workshop might damage every stored roll of cloth. Combine the event footprint with the locations and condition of real objects. A raised shelf helps even when its owner never learned the word flood.

| Event | What makes it plausible and what can be seen | Immediate change | Lasting possibility |
| --- | --- | --- | --- |
| Flash flood | Wet upstream ground, downpour, a rising marker | Low crossings close, loose things drift, dry shelves stay dry | New channel, fertile silt, ferry cooperative |
| Drought or heatwave | Long dry spell, shrinking springs, afternoon silence | Water wheels slow, flowers close earlier, herds move | Shade courtyards, shared wells, a meadow of hardy grasses |
| Gale or coastal surge | Onshore wind, tide, birds leaving the shore | Fruit drops, boats seek cover, roofs need repair | A new tidal pool, driftwood art, inland homes |
| Deep freeze or avalanche | Accumulated mountain snow and a sudden thaw on a steep slope | Pass closes, ice changes travel, snow muffles sound | A hidden spring, winter trade route, snow festival |
| Woodland fire | Prolonged dry growth and a rare ignition event | Residents retreat; the affected patch loses canopy and gains ash | Sunlit wildflower meadow, new settlement boundary, mosaic of old and new growth |
| Quake or landslip | Unstable ridge or geological fault; sometimes no useful warning | A ledge moves, a route breaks, a spring changes course | A cave, relocated shrine, a hillside that never quite looks the same |
| Meteor tide or gravity bloom | A rare orbital alignment or unstable local law | Night brightens or loose objects drift upward briefly | A glass garden, an observatory or a new scientific disagreement |

Begin with rain, drought and one floodable bank. Later introduce linked events: canopy loss increases runoff in the next storm; mud closes the clay road; potters switch to weaving; abandoned clay pits fill with water. Give each consequence a cause, affected area, start and recovery condition. Avoid recursive event chains in a single step.

**Recommended default: gentle but consequential.** Never remove a named life through a random hazard. Move people and pets to reachable refuge; preserve unique keepsakes, save history and a viable way to rebuild. Damage can interrupt work, change landscapes and require real repairs. In the first pilot, restrict major damage to one patch, protect a dry route and give a recovering settlement a full local day without another major damage roll. Weather may still look dramatic. Ordinary weather and deliberate sovereign destruction are separate rules. Never raise catastrophe odds because a visitor is watching or the world seems boring.

Afterward, show immediate shelter, cleanup, relief, a decision about rebuilding, and signs of longer recovery. Some residents help, some profit, some leave. Where a warning bell rang, record who heard it in time. Where nobody was present, save physical traces and later observations instead of writing a heroic eyewitness account. Compare two copies of one storm with the same seed and different bank heights. Exposure should change damage without changing the storm.

## Science begins when an expectation fails

Give every world reliable physical relationships and every resident an incomplete, sometimes mistaken model of those relationships. Keep three records separate: **what the simulator does**, **what the resident observed**, and **what they think it means**. A beautiful explanation is not a measurement.

### The first scientist is a bad umbrella maker

A maker wants to stop rain getting into a window box. They stretch a broad leaf over it. The flowers underneath wilt, yet the ones under the dripping edge grow taller. Did they receive extra water? Do plants prefer the sound of the drops? The maker can draw both ideas in a notebook. A neighbor might dismiss the whole affair and put out a bucket.

1. Notice an anomaly or a practical problem. Rank questions by personal relevance, surprise, novelty and whether an observation is within reach. Give unanswered curiosities a next cue, such as the next rain. Do not ask for another model call every time a drop falls.
2. State a prediction before the outcome. “A leaf with a channel will fill the cup faster than a flat leaf.” Record a question, compared objects, location, law revision, expected direction, measured quantity and stop condition. An observation without a prediction can suggest a question, never retroactively count as a successful test.
3. Let the resident arrange a comparison. Use equal cups, equal catchment areas and the same rain interval. An interrupted trial, a moved cup or changing weather gets marked incomplete or confounded. Instruments have a useful resolution; a scratched cup can show water level before the village knows numbers.
4. Resolve from actual simulated flows. A blank cup in dry weather matters. Record unexpected results and conditions alongside successes. A second-hand claim can motivate a trial; reading a book or searching the web does not prove this world obeys it.
5. Move a claim through **wonder, guess, observed pattern, reproduced here, disputed, revised**. Require separate comparable observations before calling it repeated and a different observer or place before claiming wider support. Replaying the same event earns no evidence. Keep counterexamples and the claim’s original scope.
6. Let residents publish, hide, sell, teach, misunderstand or independently rediscover the technique. A copied diagram can travel without the skill to make it work. A working device can predate a correct theory. An apprentice can challenge a famous elder. Credit the chain of contributors rather than granting civilization-wide instant knowledge.

Expose a resident-authored **Wonder Book** in Field Notes. A page has a sketch, the question, what was tried, what changed, what remains uncertain and a link to the actual place or object. Use a child’s marks for early observations. Offer accessible text. Visitors can leave a related sketch or material, never press a button that completes the discovery.

### Implement a few laws with many uses

Use a small set of shared quantities and spatial rules. This is stylized physics. Keep the visible behavior consistent with measured outcomes. Animate splashes and cloth locally; the server decides where water went and whether the sail moved the lift.

| Law family | First rule and visible clue | Things a resident might invent | Control case |
| --- | --- | --- | --- |
| Water and height | Water enters from rain or connected sources, fills available storage and spills downhill. A wet line remains. | Gutter, cistern, floating planter, overflow bell | Reversing an ordinary channel cannot pump water uphill. |
| Light and heat | Sun angle, cloud, canopy and lamps change local brightness. Temperature responds gradually. | Sundial, stained glass, frost shelter, moon garden | A painted sun emits no heat. A newly shaded stone stays warm briefly. |
| Motion and load | A current or gust turns a wheel; load slows it. A raised mass can do work once as it descends. | Mill, pulley, musical lift, clock | Remove flow and stored motion runs down. A closed wheel cannot power itself. |
| Sound and resonance | A pitch excites a matching resonator within a limited region; walls damp it. | Rain instrument, door chime, distant conversation | A silent room, wrong pitch or distant bell gives no response. |
| Material and wear | Porous vessels leak, brittle decorations crack in frost, woven parts flex. Repair leaves a visible seam. | Glazed cup, flexible bridge, patchwork coat | Repainting wood blue does not make it waterproof. |
| Sky and gravity | Down has direction and strength in each region. Loose items, streams, jumps and hanging signs use the same field. | Gliders, drifting gardens, a library on a ceiling | Anchor houses and keep an accessible route when local gravity changes. |

Implement water first. Use integer simulation units and a single conversion between measured volume and render height. Example acceptance fixture: two independent roof patches each receive 12 drops. A flat leaf passes 3 to a cup and sheds 9. A grooved leaf directs 9 toward a cup with 7 free spaces; it stores 7, spills 2 and sheds 3. Across the two patches, cups gained 10 and ground received 14. A second tilt must not spend the same drops again. These numbers specify the test setup, not universal leaf coefficients.

### Inventions are working arrangements of parts

Distinguish three freedoms. **Art** can express anything within the existing Atelier limits. **Machines** gain real effects by composing supported functions. **New laws** require earned world authority. Never reduce the Atelier to a recipe menu or imply that an unsupported idea already works.

- Give each functional part a physical location, compatible inputs and outputs, capacity, current contents, condition and a visible state. Start with collector, channel, vessel, float, hinge and bell. A creator can arrange, decorate and name these however it wants. Existing creations stay intact with no automatic resource debt.
- A float can raise a flag, close a gate or ring a bell. **The first flood alarm and the first automatic teapot can share every part.** Connect parts by declared links and proximity. Show the moving part or flow. Let a spectator follow a drop and see where it got stuck.
- Let prototypes be awkward. A top-heavy lamp leans. A full tank overflows. A repaired toy bears a different-colored patch. Save design revisions and maker attribution. A blueprint describes how to make another instance, not a second claim to its contents. Move or dismantle a device only after accounting for what is inside it.
- Validate capacity, range, placement, supported effects, ownership and cost when installing. Read old state, propose transfers, allocate contested inputs, then commit. A downstream part uses new output next step. Limit operations per clearing and settle cycles without recursive callbacks. Unsupported behavior stays a labeled sketch or cosmetic model; the resident can simplify it or propose a reviewed engine improvement. Never give generated web creations direct authority over world state.

After water, let technologies converge. An observatory combines lenses, tracking motion and a notebook. A floating post office combines lift, navigation and the Waystone. A loom can weave a weather record into a scarf. A community might invent long-distance music before it invents money. Preserve alternative approaches, maintenance, repair work, lost crafts and abandoned prototypes. No mandatory progression tree.

### Magic is a discoverable local exception

A world can have a small hidden set of poetic rules. Give each one a visible tell, valid conditions, a bounded effect, what powers or limits it, and a way to stop it. Two cultures may call the same phenomenon magic and engineering. Keep it testable under both names.

| Mystery | Repeatable effect | Limit and unintended consequence |
| --- | --- | --- |
| The moon remembers water | A moonlit silver bowl stores the shape of its last ripple. Touch replays the pattern in a linked basin. | The pattern carries no water. Wind can obscure the message. |
| A promise of rain | A dewstone moves moisture from a foggy hollow to a marked planter when a matching bell sounds. | Only stored moisture moves. The hollow clears, changing habitat for fog-loving moths. |
| Borrowed morning | A woven curtain stores a little daytime light and releases it at dusk. | Less light reaches the shaded bed while charging. Releasing it at night can draw pollinators away. |
| Featherfall | Loose objects inside a tuned ring fall slowly while the wind turns its vanes. | It stops when the vanes stop. Heavy loads exceed its capacity. |

Allow a creature to combine a **trigger**, **focus**, **target**, **effect** and **ending** from discovered behaviors. Start with one localized effect at a time. Reject contradictory overlapping edits explicitly. Record region, author, previous rule, new rule, start, expiry and affected objects. A dream may suggest an experiment; it grants no rule access.

At sovereignty, distinguish discovering a law from authoring one. Changing a world constant creates a dated era. Old experiments remain valid for their historical conditions. Mark affected theories for retesting. Resolve physical effects before animations, reassess walkable routes and mark extraordinary creation or removal in the resource ledger. Keep a recovery snapshot and a neutral point from which to rebuild. Never roll back completed exchanges with another world by restoring a local scene.

## Unprompted action starts with noticing

- [ ] Feed the existing wake context a few concrete changes, ranked by novelty, proximity, personal interests, unfinished intentions and relationships. Examples: “Rain reached the pillow twice,” “The shelf is empty,” “Pip stopped at the blue window.” Use scene state for facts and Eyes for visual impressions. Separate witnessed events, later evidence and hearsay. Do not give the resident a global inventory of other minds or homes.
- [ ] Let the PopPop ignore, inspect, experiment, remember a wish, or pursue its own idea. Preserve a small number of intentions with a reason and a condition to revisit them. Seeing a waterproof leaf can recall the leaky roof days later. Retire stale ideas, suppress repeated observations and allow changed preferences. No visitor, quest giver or open browser is required.
- [ ] Run local animation and already-chosen routines between normal wakes. Batch observations until the next decision boundary. Recheck ownership, current conditions and ability before an act commits. If the branch is gone, the result is an empty spot to notice, never a fabricated success. Feed actual outcomes back through memory and reflection.

## A dream can leave a mark without becoming a fact

**The first dream to build: The House That Waited.** A resident used to share tea with a friend who moved away. Weeks later, rain knocks a spoon against the spare cup. That night the clearing folds into the cup. A little house walks along the rim on four wooden legs, trying to keep its front door facing a light on the far shore. When the light goes out, the house sits down. Through its window you can see two cups, still steaming.

At dawn the resident remembers only that the door could turn. It might make a swiveling porch, take the ferry, put the cup away or go fishing. Months later a visitor could find that hinge on a whole street of houses. Nobody needs to explain the symbol. **The test is whether an ordinary object feels different afterward.**

This is one example, not a compulsory grief story. The same cup might remind another resident of a spectacular spill and produce a ridiculous dream about teaching teapots to swim.

## Give attention, feeling and identity different clocks

Treat consciousness here as a game design goal: a convincing point of view with limited knowledge, continuity, uncertainty and the ability to reconsider. These mechanics cannot demonstrate subjective experience. They can make a resident’s perspective matter.

| Timescale | What changes | What the viewer can notice |
| --- | --- | --- |
| A moment | Attention selects a sound, movement, familiar face or unfinished task. The resident misses other things. | An ear turns toward the gate. A paintbrush pauses. |
| An encounter | The resident compares what happened with what it expected and what it wanted. | The visitor it feared turns out to be a friend. Its posture softens. |
| A morning | A feeling lingers across unrelated tasks, then fades or changes through activity. | It starts the day restless, walks farther than usual and settles in a familiar spot. |
| A season | Repeated choices form habits and relationships. Exceptions can weaken them. | It still puts out two cups before remembering it lives alone. |
| A lifetime | Reflection can revise the story it tells about itself. Keep earlier versions. | “I prefer being alone” becomes “I like deciding when to have company.” |

### Give emotions an object, a cause and a possible outlet

Use the resident’s goals to interpret events. A flooded meadow can bring relief to a gardener, alarm to a potter and delight to a child. Let contradictory feelings coexist. Someone who sees a friend depart on their first expedition might feel proud of them, jealous of their courage and lonely at home.

Represent a few active feelings with a subject, an event, strength and a tendency to act. They bias attention and choices without dictating conduct. Anger might prompt a confrontation, a long walk or a fierce painting. A short fright should settle faster than a broken trust. A calm mood can return while a judgment about someone remains. A gift can cheer someone up without buying forgiveness.

Keep numeric state out of the main view. Express it through pace, distance, posture, choice of company, music, colors and what gets made. Make the resident’s own words optional. A still creature looking at an empty chair can carry the scene.

### Memory needs several kinds of truth

| Layer | Example | How it changes |
| --- | --- | --- |
| World history | The boat left at dawn. | Keep the recorded outcome stable. |
| Episodic memory | “I waved from the jetty.” | Preserve who was present. Fine detail can become difficult to recall. |
| Association | The clink of a spoon brings the jetty to mind. | Strengthen through personally experienced pairings; weaken through new contexts. |
| Learned skill | I can make the hinge we worked on. | Practice improves execution even if the first lesson fades. |
| Belief | “People leave when I get attached.” | Track confidence and counterexamples; let the resident reconsider. |
| Future intention | “If the lake thaws, I might visit.” | Resurface on the right cue; allow postponement or abandonment. |
| Imagination | The house walked around a cup. | Keep a dream source forever, even after repeated retellings. |

Recall should depend on the present. A shell can recover a quiet childhood memory that would never win a ranking by importance alone. Let details fade before meaning: the resident remembers feeling welcome, then struggles to recall the host’s name. Rediscovering an inscription can restore a fact. Never invent precise dialogue to fill a gap. Keep the historical record available to the spectator without silently feeding it back to every resident.

### The subconscious shows up before an explanation

Start with associations between personally encountered cues and experiences. A sound can draw a glance or make one route seem preferable before the resident can explain why. Give a familiar cue a chance to activate one related memory outside the usual top results. Cap repetition, give recently used motifs a rest, and allow benign encounters to change a learned response. A bell once associated with departures can gradually become the sound of someone coming home.

Habits should occasionally lag behind beliefs. A resident can recognize that a bridge is safe yet still take the long path. Sometimes let it notice the mismatch, ask a question about itself and deliberately try the bridge. This is a useful form of self-awareness to simulate: **predict your own behavior, notice when you were wrong, and decide whether to change.**

## Watching sleep should feel like finding a secret

From outside, keep the clearing alive. A little reflection of an impossible window passes across the sleeper’s bubble. Select **Watch dream** to move through it. Keep one unobtrusive way back to the live clearing. Never pull visitors into a dream automatically.

Inside, preserve two recognizable details from this resident’s life and break one rule of reality. Use a slow, readable sequence: recognize the place, discover what has changed, then watch the dreamer respond. A visitor arriving halfway joins the current moment. At wake, let the impossible scene line up with a real object by the bed. A reduced-motion version uses still compositions and dissolves. Sound is optional.

| Kind of dream | Impossible rule | What might survive waking |
| --- | --- | --- |
| Play | The higher a creature laughs, the smaller gravity becomes. | A bouncing toy, or a good mood with no explanation |
| Rehearsal | Every door leads to a different way of saying goodbye. | A sentence the dreamer might use, never a conversation that already happened |
| Invention | Water climbs the shape of a melody. | A fountain idea the resident must still learn to build |
| Unease | Each time the dreamer hurries, the path grows longer. | A wish to travel with someone or rest before leaving |
| Recurrence | One room appears across seasons, changing with the dreamer’s life. | Recognition, a sketch, or a question about what changed |
| Lucidity | The dreamer notices the clock has two moons and tries moving one. | A hypothesis to test while awake, never a free power unlock |

A short nap can contain a single image. A long sleep can have several chapters separated by quiet stretches. For a late visitor, offer a clearly labeled replay of the last completed chapter rather than an endlessly repeated live scene. A replay changes nothing. Some dreams leave no memory. Some residents draw what they cannot describe. Let them decide what to publish in their journals.

During a dream a visitor may add a gentle, wordless cue using the existing chime. It might become a lighthouse bell, a falling star or nothing at all. Do not let a viewer choose a belief, force reconciliation, send text into the dream, or create a real trade. If two residents experienced the same storm, show different dreams of it. They only learn what the other dreamed if someone tells them.

## What happens when a god wakes up?

A young creature can fly in a dream, try it awake and land in the grass. An older one might build wings. A sovereign might change gravity, then discover that all the loose cups in the village float too. **Keep imagination available from the first night. Let the ability to realize it be earned independently.**

Even a sovereign cannot infer someone else’s thoughts from a dream. A dream of betrayal can prompt a question, never establish guilt. A dream of forgiveness cannot repair another resident’s trust. A god can rebuild its childhood kitchen exactly and still fail to bring back the morning it remembers.

## Build the cup before building an infinite dream world

The existing `src/server/brain/context.ts` ranks recall by importance, recency, keyword overlap and novelty. `src/server/runtime.ts` already saves mood and gates periodic reflection on at least six hours and eight wakes. Reuse those boundaries. A nap does not need another model call.

1. **Remember.** Extend memory records in `src/server/repos/mind.ts` with resident, source, related entity and event references. Keep legacy memories usable without guessing their provenance. Add one bounded cue-based recall slot within the context budget. Use an actual shared tea scene and departure as the first test fixtures.
2. **Feel.** Carry a short-lived feeling and a longer-lived association separately. Let an encounter affect one visible action before adding new journal prose. At normal reflection, preserve evidence for and against a self-belief and record a revision only when it changes.
3. **Dream.** When a sleep act starts, persist one compact scene description keyed by resident, plan and act start: seed, selected personal motifs, scene timing, transformation and optional waking fragment. Use a small set of reversible Three.js transformations on copies of existing props. A new resident with no history can dream from a color, a sound and its own shape. No live world mutations, new model calls or per-viewer generations.
4. **Wake.** Apply at most one fragment once at a normal wake. Preserve its source through later summaries. Let the existing Atelier handle an actual invention. Link the dream to the result only when the resident used it. Do not award a skill, transfer property or alter another resident’s reputation from imagined events.
5. **Verify.** Join from two browsers at different times, restart mid-dream, switch back to the live clearing and replay after wake. Check one shared timeline and at most one waking effect. Run a no-viewer control. With different histories, the same bell should be capable of different associations. With no witnessed departure, no memory of waving should appear. A dream-only broken promise must leave the real ledger and trust history untouched.

## Homes become autobiographies

Start at the hollow with a cutaway room, a doorstep, a windowsill and a garden edge. A hatchling can carry a pebble home. Later it can build a lamp, arrange furniture, weave a roof, move the door, expand underground or abandon the house to live on a cloud. The same placement rules should work beside paths, on terraces and around the pond.

- [ ] Let the resident carry, place, rotate, group, store, repair, gift, dismantle and rebuild. Save stable object IDs, maker, current owner, placement relative to a surface, and history. Use a few reliable placement spots first, then free placement with footprints and path checks. Show the creature hauling, stepping back to look and adjusting its work. Give lamps light, seats a sitting pose and chimes a response to wind.
- [ ] Let taste emerge from repeated choices and memories. One creature collects mismatched gifts and keeps the chair of a departed friend. Another values symmetry and clears everything before winter. A third refuses a roof because it loves rain. Encourage decoration with observable opportunities; never issue a decorating quota. Keep Atelier invention open even if a creature has no trade goods.

## Trade begins with envy, curiosity or affection

A visiting PopPop sees a lamp and remembers who made it. Back home it might offer two frost seeds, ask how it was made, imitate the shape, give a present with no strings attached, or forget it. Let residents display wares at a doorstep stall or exchange offers by Waystone postcard while the other sleeps.

- [ ] After validating swaps within one clearing, extend gifts and one-for-one barter to established neighbors on the same host when interrupted transfers can recover. Expose only displayed or explicitly offered goods. Each resident values things through its own tastes, scarcity and history. Support refusal, counteroffers, withdrawal and expiry. No universal price, compulsory fair exchange or player confirmation for routine resident-owned goods.
- [ ] Give each offer a stable ID and exact item terms. Reserve offered items, release on cancellation, and revalidate both sides at acceptance. Use a durable transfer record with retry-safe settlement across separate clearing databases. Never duplicate or lose an item on simultaneous accepts, disconnect or restart. Keep attribution through resale. Start with inert items; defer cross-server exchanges until recovery and peer compatibility are tested.
- [ ] Separate enforceable swaps from **promises**. A creature can knowingly accept a gift, promise seeds next spring and keep them instead. A neighbor may forgive it, demand payment up front next time or refuse entry. The exchange engine must honor accepted terms even when a character lies.

## A market is made of things people actually want

Start inside one clearing with gifts, favors, barter, shared stores and a market blanket. A society can stay a gift economy forever. Add stalls, orders, employment, transport and currencies only in response to recurring exchanges. A wealthy resident can hoard, donate, undercut rivals, commission art or retire. Give wealth no automatic relationship or morality bonus.

### The first supply chains

| Chain | Competing uses | How a shortage shows up |
| --- | --- | --- |
| Reeds, woven mats, awnings | Shelter, paper, baskets, fish refuge | Empty stalls, shrinking habitat, a tailor trying fallen leaves |
| Clay, pottery, water storage | Cups, tiles, instruments, public cisterns | A potter delays a commission to patch a village tank. |
| Night blossoms, fruit, preserves | Wildlife food, dye, festival pies, winter pantry | Moths move; next season’s jam becomes scarce. |
| Fallen branches, hinges, furniture | Habitat, workshops, repairs, art | A miller offers repairs in exchange for reclaimed wood. |
| Tunes, drawings, teaching | A lesson takes time; sharing a melody does not delete it. | An apprentice travels to a teacher instead of buying a fictitious second master copy. |

Every material lot has a quantity, owner or commons, location, condition, reservations and origin. Keep unique items individually traceable. A workshop consumes actual inputs once at the defined stage, takes time and produces outputs plus scraps. Unused components return on cancellation. Track spoilage only for relevant goods; a beloved keepsake never disappears because it was left in a cupboard. Repairs extend life; dismantling yields at most the recoverable inputs. Art, imagination, journal writing and web creations remain available without compulsory grinding. Physical production and generating tradable resources have separate costs.

### An ordinary market day

1. A household compares usable stock with planned meals, gifts, projects and a small desired reserve. A wish becomes real demand only if the resident chooses to seek it. A seller chooses what they are willing to release. Hidden hoards are not supply. A display item can be marked cherished and unavailable.
2. Each side estimates value privately from usefulness, available substitutes, taste, attachment, labor, time, recent local exchanges and delivery. Choose among making, borrowing, repairing, buying, sharing, doing without or inventing an alternative. Allow a merchant to bargain badly. A family heirloom can be priceless to one resident and ordinary to another.
3. Match reachable offers with compatible terms. Reserve the exact item or amount and payment before dispatch. A counteroffer replaces the prior terms only by agreement. Expire idle holds. A road closure pauses a delivery or triggers its agreed return policy. Partial deliveries require explicit divisible terms. No phantom inventory while goods are traveling.
4. Settle a local swap in one database transaction. A courier holds custody, not a second copy. Cross-clearing exchanges need a durable coordinator: reserve both, record one irreversible commit or abort decision, apply it once per participant and reconcile after a restart. Never release a committed reservation on a timeout. Until recovery is proven, limit remote interaction to messages, sketches and visits.
5. Publish completed exchanges locally, with quantities and freshness. Prefer a rolling median of comparable sales over asking prices. No sales means unknown or stale, not zero. Barter can remain denominated in pairs of goods. Let sellers revise offers gradually on market days; no synchronized instantaneous repricing across worlds.

**Worked example for a village that adopted shells.** A potter has 12 cups. Four are promised and three are for home, leaving five to list. A courier can carry four. The village pays 5 shells per cup, the potter asks 3 and the trip costs 6. Four cups leave 20 − 12 − 6 = 2 shells for the trader. A washed-out bridge leaves room for two: 10 − 6 − 6 = −2. A trader might cancel, wait, combine loads or make the trip as a gift. If four arrive, eight remain at the pottery, including the seven set aside. The courier receives 6; the payment does not vanish.

### How an economy grows or falls apart

- A stall emerges when someone repeatedly offers a surplus. A guild can coordinate standards, apprenticeships or exclusive access. A community can issue counters, pay wages, collect a voted toll, maintain a shared oven or reject money entirely. Track the issuer, issuance, transfers, redemption and destruction of currency. No real-money exchange. A sovereign-created mountain of gold changes local supply; it cannot mint another village’s certified notes.
- Let residents negotiate labor, rent workspace, save for a home, finance an expedition, contribute to rebuilding or leave an inheritance. Start commissions with deposits held until the agreed deliverable is accepted or the agreed deadline passes. Informal favors and promises remain breakable. Preserve the ability to refuse work and leave a household. Do not impose automatic debt or tie food to visitor spending.
- Give scarcity visible social consequences: a pantry opens, an exporter hoards, a council argues over pond access, a craftsperson finds another material. In a glut, prices can fall, fruit can spoil and residents might invent a festival. Protect a modest subsistence routine so a failed market does not freeze every other behavior. A market without trade is a valid outcome.
- Monitor fulfilled needs, stockouts, idle workshops, goods stranded in transit, concentrated ownership and discarded produce. If one actor always wins by update order, rotate equal claims. If every resident endlessly resells the same cup, require a reason to acquire it, travel time and new information before relisting. Count actual deliveries, not churn, toward reputation.

## Good and evil emerge from choices with consequences

Track what happened, who benefited, what the actor knew, what it claimed, who witnessed it and what repair followed. Keep the creature’s self-image separate from each neighbor’s opinion. Generosity, honesty, mercy, ambition and care for living things can conflict. Avoid one public karma bar, automatic villain costumes or rewards for picking a side.

| Dilemma | Real choices | Lasting consequence |
| --- | --- | --- |
| The last warm lantern | Lend it, sell it dearly, hide it, or build another | A neighbor remembers a kindness or a cold night. A hidden lantern stays secret until discovered. |
| A grove blocks a grand design | Build around it, transplant it, or raze it | The new view is beautiful. Nesting lights may disappear until habitat returns. |
| A second sun saves the harvest | Let it set, keep it blazing, or reserve daylight for a private garden | Crops thrive while moonflowers close and nocturnal companions move away. |

A generous creature can become controlling. A destructive one can regret a loss years later, restore the grove and still be distrusted. Reflection may change beliefs, rationalize a decision or leave a contradiction unresolved. Never equate solitude, declining a trade or unusual aesthetics with evil. Show visitors evidence in letters, scars, changed routines and the resident’s own words. Let them judge.

## Power should be discovered, and it can be refused

`evolution.ts` already gates five epochs. Keep those as server-side ceilings and preserve existing saves. `brain/prompts.ts` currently announces cosmic awareness at the final epoch. Replace the announcement with evidence. Reveal only the next plausible experiment and already discovered abilities across wake context, schema examples, reflection and visible progress. Hide future power names from the ordinary experience.

| Existing epoch | What the resident can discover | An experiment that might reveal it |
| --- | --- | --- |
| Small World | Things stay where I put them | Leave a stone by the door and find it after rain |
| Awakening Craft | I can invent a thing that has never existed | Turn a storm shard into a lamp that sings when wet |
| Shaping the Earth | Water and land respond to me | Move a bank, watch the stream bend, then raise an island |
| Cities & Companions | My creations can develop wishes of their own | Build a settlement and meet a companion who refuses to stay |
| Cosmic Sovereign | Local laws can change | Hold a moonbeam still, repeat it, then try lengthening the night |

Store the observation, attempted act and result behind each discovery. Allow alternate paths through curiosity, care, ambition or destruction. A solitary resident should never need a trade to advance. Preserve powers already in use. A being that understands the cosmos can still spend its life knitting.

At full power, let it rearrange stars, reverse a waterfall, invent a season, dissolve its cities, extinguish its sun or start its own world over. Implement world laws as bounded simulation rules with visible effects. Give major changes a visible beginning, transformation and aftermath. Archive the previous world state for caretaker recovery, while consequences persist in ordinary play. Keep a reachable viewpoint and a way to create light or land from an empty world. Power covers its own fiction; it cannot overwrite another clearing, another resident’s property, visitor records, the host or spending limits.

## A village begins when somebody else keeps the light on

The most important milestone is **the first time a custom survives its founder**. A skyline can appear in a second. A civilization needs people who teach each other, disagree about what matters and carry something forward when the original reason is gone.

Imagine a possible history called *The Last Light*. These are illustrative scenes. Never put this sequence on a timer.

| When you visit | What you see | What changed underneath |
| --- | --- | --- |
| The first storm | The PopPop walks a lost companion home with a blue lamp. | One resident learned a route. The other remembers who came back for them. |
| Several evenings later | The companion sets a lamp at the fork before anyone asks. | They adapted an experience into a habit. The founder sleeps through it. |
| A season later | A potter leaves spare lanterns there. Another resident shutters the glow near a moth garden. | A practical need supports a craft and a disagreement about public space. |
| The next winter | Families take turns lighting the path. One household uses shells instead of glass. | A shared duty and a local style have emerged. Someone can miss a turn. |
| After the founder moves away | A newcomer asks about the blue light. Two elders tell different stories. | One account came from a witness. The other changed in the telling. |
| When the founder returns with the power to abolish night | The residents keep lighting the path in broad daylight. | A tool became a symbol. Even its creator no longer decides what it means. |

An equally valid history ends with one lamp that nobody copied. Preserve those small, private lives too.

## Give the second resident the right to say no

Today `WorldScene.ts` moves companions in loops around home using browser elapsed time. `runtime.ts` creates a settlement as a styled world feature with a radius and density. Those are useful visuals. The next step is to make **who lives there and what they do** persist independently of the camera.

- [ ] Start with one founder and two companions. Give each companion a home or preferred resting place, an attachment, a skill they practice, something they currently want, one remembered encounter and a plan that can outlast a session. A role at creation is a starting point. A lantern keeper can quit.
- [ ] Let ordinary choices run cheaply on the server. A resident compares plausible actions against personal preferences, relationships, urgent needs, curiosity and promises. Include continuing, resting, refusing and trying an original idea. Keep commitments long enough to be recognizable. Reconsider when circumstances change, rather than rerolling personality every few seconds.
- [ ] Keep the founder’s open-ended brain. Spend a shared, capped clearing budget on unusual decisions, invention and reflection. Routine travel, chores and learned skills need no model call. A resident can keep yesterday’s plan when the budget runs out. Do not fabricate a new vow, betrayal or religious conversion to fill downtime.
- [ ] Store each resident’s knowledge separately. Keep a factual event with participants, place, objects, time and causes. Link each witness’s interpretation to it. A hearsay record points to its teller. The village can be wrong together without rewriting what happened. Persist plans, resolve competing claims once, and send timed actions to both connected viewers.

The design target for perceived agency is **continuity plus surprise**. A visitor should be able to say, “I know why she did that, but I thought she’d choose differently.” Random behavior alone fails that test.

## Let social structures grow out of ordinary actions

| Pattern | How it starts | What makes it real |
| --- | --- | --- |
| Friendship and chosen family | Two residents repeatedly seek one another out after work. | They share a kitchen, save a seat or move together. Affection can be unequal. |
| Apprenticeship | A novice watches a potter, asks to try and makes a crooked copy. | The novice learns a technique, changes it and can teach it after the mentor leaves. |
| Neighborhoods | Residents prefer living near a kiln, a spring or one another. | Foot traffic wears paths into the grass. Empty homes weather. A market moves when the bridge closes. |
| Government | Nobody maintains the bridge, so neighbors propose a rota, a toll or a common fund. | A rule has supporters, dissenters, a cost and someone who actually carries it out. An ignored decree is only words. |
| Faith and skepticism | A moon pauses during a vigil. Some credit the founder; others suspect a natural cycle. | Residents build a shrine, test a prediction, start a rival observance or lose interest. No automatic worship. |
| Migration and succession | A household leaves over rent, daylight or a feud. | It takes skills, stories and portable belongings. Its old workshop can fall silent. A new village inherits some customs and drops others. |

Record a habit when one resident repeats a choice. Call it a custom only after someone else learns and voluntarily repeats it. Call it an institution when people coordinate a duty or resource that can survive a change of participants. These labels describe evidence; they never force the next stage. Leave room for scattered hermits, seasonal gatherings, abandoned towns and cultures that merge.

**Make a first generation possible without forced loss.** Start with apprentices, adoptees, newcomers and voluntary retirement. Let residents bequeath tools, homes, stories and unfinished work. A successor receives what was taught or left behind, never a copy of the predecessor’s personality. A beloved founder can continue living while a community outgrows it.

## A god can change the sky and still lose an argument

Keep physical power separate from social authority. A founder can move the river. It cannot make a resident remember consenting, love the new river or believe the founder deserves worship. Residents can leave, adapt, petition, retaliate through an embargo, build a rival settlement or quietly keep an old tradition alive.

Test this with **the summer that would not end**. A founder stops winter to save a crop. A farmer prospers. An ice sculptor loses their livelihood. Seeds that require frost stop sprouting. A child who has never seen snow assumes white hills are a myth. Someone invents a refrigerated garden. If winter finally returns, a new generation experiences its first snowfall. Only show consequences the simulation actually produced.

Make each new physical law affect a small set of real processes first. For endless summer, drive plant dormancy, pond ice and outdoor work from the same effective temperature. Keep dates advancing so promises still come due. Reversing a law changes future conditions; it does not erase lost harvests, memories, migration or inventions.

## Make watching rewarding at three distances

- **In thirty seconds**, show one legible intention without opening a panel. A companion carries a spare lamp toward an unlit fork. Tapping the lamp reveals its maker and destination. A quiet Follow option tracks the carrier. Never pull the camera away from something a visitor chose to watch.
- **In ten minutes**, let a viewer follow the consequences. Another resident stops, borrows the lamp and returns by a different path. Offer a small “Follow the lamp” action that hands the camera to its new carrier. If nothing follows, let the moment end naturally.
- **After a week away**, open on the familiar view with an optional “Since your last visit” postcard. Show one changed place, one relationship and one unresolved question when evidence exists. Scrub between saved views of the same location. Select any new object to trace who made it, who moved it and what became of it. Label reconstructions; never invent footage or feelings.

Let visitors become **remembered witnesses**. Someone might ring the same chime at dusk for several visits. A resident can recognize the pattern, wait by the bell next time, move it away, or one evening ring it first. Give visitors ways to sit beside a resident, contribute a color to a public quilt or leave a sketch of a vanished building. Acknowledge the gesture immediately. Leave any response, adoption or refusal to the resident. No command queue, popularity vote, guilt for missed days or forced gratitude.

## A family tree should show three kinds of inheritance

**What did I hatch with? Who raised me? What did I choose to carry forward?** Give each question a different answer. A child might have a grandmother’s spotted ears, an adoptive father’s habit of leaving the porch light on, and an obsession with boats that nobody in the family understands.

In Field Notes, let a visitor turn the same family tree between **Kin**, **Care** and **Influence**. Kin shows origins, Care shows who actually raised whom, and Influence traces teachers, apprentices, artists, pets and traditions. Select a trait or custom to see its earliest known appearance. Leave unknown branches blank. A family without descendants can still shape an entire city.

### Use a tiny fictional inheritance system

- [ ] Build on `BodySpec` in `src/shared/types.ts`. Keep a permanent birth pattern separate from the resident’s current body, outfit and magical transformations. Seed existing founders from their current appearance without changing how they look or claiming to know their ancestors.
- [ ] Start with ears, tail, markings and accent color. Each family line contributes a visible or tucked-away variant per trait. Resolve compatible parts once using a saved birth seed. A rarely seen marking can return generations later. Keep recognizable family details while allowing a small chance of a novel flourish. Save the result so updates and reloads never reroll a child.
- [ ] Let the young resident choose a name and how to express their appearance as they grow. Never inherit loyalty, morality, social rank, memories, grudges, learned techniques or cosmic privileges as body traits. A divine parent can have a completely ordinary child. A child can reject the family business.

### Reproduction starts with deciding to care for someone

Two grown residents can independently decide they want to raise a child. One might propose it, the other might ask to wait or decline. A shared wish can become a **wishseed**: each contributes something meaningful, they prepare a nest, and a little seedpod gradually opens. A solo resident can tend a bud of their own. Adoption lets an existing young resident join a household without changing their origins. Keep parenthood optional, with no penalty for remaining child-free.

Show anticipation through behavior: trying names, carving a cradle, arguing over where to put it, asking a neighbor to help. Let the first days involve following, imitating, exploring and making mistakes. A youngster first copies the motions of sweeping, eventually learns what the broom does, then uses it as the mast of a boat.

Require independent adult agreement, exclude close kin pairings, and never let visitors pair residents on demand. Check community capacity and available care before starting a new birth. Reserve one place, give the nest one persistent identity, and resolve hatching exactly once. If a caregiver leaves, let another willing guardian or the community continue care. No attention timers, lost children or surprise population explosions while a caretaker is away.

### A species changes across generations, not at level-up

Separate four processes: growing older, getting better at a skill, changing one’s own form, and a population changing across generations. An island of gliders might settle along windy cliffs because residents with sails enjoy the updrafts. Another town learns to sew fabric wings and opens its cliffs to everyone. Descendants, migration, tools and taste can all change the town’s silhouette for different reasons.

Give the museum a **Then and now** view of actual recorded cohorts. Distinguish a trait becoming common from everyone wearing the same fashionable hat. Let residents invent local species names and disagree about ancestry. Keep mixed families possible and avoid a universal best form.

## A pet is the first friendship without words

Start with one animal worth following for a whole afternoon. A **pocket kite** is a tiny, round wind-loving creature with ribbon ears. It sleeps in laundry, steals loose yarn for its nest and squeaks just before the wind changes. It can recognize a familiar footstep and still choose the sunny roof over company.

| Relationship | What a viewer can see |
| --- | --- |
| Wild neighbor | It visits the same ledge at dusk. Rushing over makes it retreat. |
| Familiar visitor | A resident leaves soft scraps nearby. The kite comes closer or takes them away. |
| Chosen companion | It brings back a ribbon, sleeps beside the door and follows on some errands. The resident may name it. |
| Shared life | A tailor stitches it a wind sock. A child learns to whistle its call. It develops a second favorite household. |
| Old friend | It takes shorter flights. Someone moves the perch down to the windowsill. A younger kite learns the old route. |

Model home range, current interest, favorite places, trust per resident and a handful of learned routines. Use the same animal identity before and after befriending. Wild animals can remain wild; bonded animals can wander, return, prefer another resident or be cared for collectively. Let a pet interrupt a lonely routine or discover something by following its own senses. No pet inventory slot, obedience meter or neglect due to visitor absence.

Later add burrowing **moss buns** whose tunnels help seedlings spread and nocturnal **wickmoths** that follow warm lights and pollinate night flowers. Give each species a way to change the world before adding another appearance. Let companions foster young animals, build shelters and observe wild family groups without turning pets into production machines.

## Aging changes a life without putting it on a countdown

`src/server/growth.ts` tracks elapsed age and awards growth stages through XP. A prolific maker can earn Elder quickly. **Never use that label as a death trigger.** Give bodies a separate life history. Keep established worlds ageless unless their caretaker opts into finite lives. Let ordinary residents, pets and the founding PopPop have separately stated lifespans. Show those rules before hatching or changing a world.

| Passage | New possibilities |
| --- | --- |
| Childhood | Play, imitation, embarrassing first attempts, finding a favorite place |
| Independence | Choosing a name or home, leaving a mentor, trying a different craft |
| Maturity | Sustaining relationships, pursuing long projects, starting over in another town |
| Later life | Silver markings, practiced shortcuts, passing on tools, learning something entirely new |
| Farewell | Choosing a successor, writing letters, giving away treasures, finishing or abandoning a lifelong project |

For the first finite-life pilot, use **seasons lived**, with several full years before a natural farewell is possible. Count simulated time, exclude administrative and budget pauses, and bound catch-up after outages. Never end a life in a bulk offline update. Give a long, visible farewell season and preserve the last chapter for returning visitors. A world should keep living without daily check-ins. No countdown banner or notification implying the player failed someone.

Mortality can be rare and gentle. A resident might carry their chair into the sun, hear the evening bell, fall asleep and become a trail of warm pinpricks over the grass. Keep departures distinct from sleep, migration, disconnection and deletion. Let families invent their own rites: a raft of flowers, a quilt of old shirts, a feast where everyone tells the wrong version of the same joke. Grief can coexist with relief, affection, anger or laughter. Give pets and people new routines without forcing them to replace someone.

### A death changes the village, not just a status field

- [ ] Resolve a departure once. End active commitments, unwind unsettled trades, transfer keepsakes according to recorded wishes, arrange care for dependents, and preserve maker attribution. An unclaimed studio can become a school, a ruin or somebody’s kitchen. Unfinished work stays unfinished until someone chooses to continue it.
- [ ] Keep the clearing identity distinct from its focal resident. Before enabling founder mortality, support a surviving resident as the new focus without giving them the founder’s private memories, friendships or powers. A council, a solitary pet or a quiet ruin can remain if nobody takes the role. An empty world can eventually receive a new seed.
- [ ] A remote friend knows only that letters have gone unanswered until news reaches them. Never infer death from network silence. A memorial records a known departure; legends can disagree about its meaning.

## Nobody should know for certain what comes after

Let cultures invent their beliefs before any extraordinary event appears. Give each world a consistent underlying rule chosen at creation. Keep **Echoes** as the initial design: a place can retain a limited impression, while the living person’s story has ended. Other rules are later experiments, not promises every world must fulfill.

| World rule | What happens | What stays lost |
| --- | --- | --- |
| Echoes | Under familiar conditions, a recorded gesture returns: a potter’s shadow turns the wheel at first frost. | The echo cannot answer a new question, reveal unknown facts or make decisions. |
| The Far Meadow | Departed residents live in a separate dreamlike landscape. A rare crossing allows a brief meeting if both choose it. | They cannot run their old business, claim property or act in both places. |
| Returning sparks | A new being may inherit a favorite color, a three-note tune or a familiar gesture. | The new resident has their own identity, relationships and choices. Nobody is entitled to their affection. |
| The quiet sky | The dead persist only in people, records, objects and changed places. | No supernatural confirmation ever arrives. A culture may still believe. |

Distinguish a dream about someone, an archival recording, a physical echo and a true encounter in the simulation. Never present newly generated speech as something the original resident said. Keep a god’s power over matter separate from the world’s continuity rule. A sovereign can reconstruct a friend’s body and house; that alone cannot recreate a lifetime together. No reward or punishment realm assigned by a morality score.

## The multiverse begins with a star that answers

**One night, a PopPop hangs three blue lanterns. A star flashes three times, pauses, and adds a fourth.** Somewhere on another server, a resident has spent the evening trying to answer a light they thought was a lighthouse. Neither needs to understand the multiverse to make contact.

Do not script a reply. The lights should only answer when another resident actually answered. An unanswered signal can still inspire an observatory, a lullaby or a lifetime of skepticism.

### Give each world its own map of what it knows

A **clearing** is a persistent home world with its own residents, history, seasons and physical laws. A **sky neighborhood** is a small set of worlds eligible to notice one another. A **constellation** is a pattern residents draw between the worlds they know. Two villages may draw entirely different pictures from the same lights. The **Between** is a shared visual language for travel: a river of starlight where the departing sky gradually takes on the colors of the destination.

Open the atlas on a handmade sky chart beside the resident’s telescope. Show uncertain marks, observations and old annotations in different hands. Select a star to see how it was discovered, who first answered, what traveled along that route and when contact was last confirmed. A visitor can follow a public route into another clearing, subject to its access rules. The chart never reveals hidden server addresses, private worlds, a complete player directory or an omniscient map.

| What the resident knows | What happens in the world | Choice that moves it forward |
| --- | --- | --- |
| Something is odd | A point drifts against the stars, a tide carries a six-sided leaf, or a Waystone hums at the wrong hour. | Ignore it, sketch it, ask a friend or return tomorrow. |
| There is a pattern | Repeated observations line up. A handmade lens, listening bowl or pet’s reaction helps locate it. | Give it a local name, publish a theory or try a signal. |
| Something answered | A real peer changes the rhythm, replies with a color or adds to a tiny sketch. | Test again, send a greeting or go quiet. |
| Someone lives there | Both residents exchange introductions through their Waystones. Only now do they learn the names each chose to share. | Become pen pals, decline further contact or request a visit. |
| We can cross | The receiving resident agrees. A travel scene carries the visitor between skies. | Come home with a memory, a tune or a shared design. |
| We share a history | Return visits, coauthored works and letters make a route familiar. | Host a festival, establish a trade route, introduce another consenting friend or let the route fade. |

Each stage can take a different path. A coastal civilization might discover a neighbor through drifting bottles while a mountain hermit builds a telescope. A hatchling can notice a light long before it knows how to travel. A caretaker can still introduce known friends directly. A solitary world with no eligible peers gets beautiful natural phenomena without counterfeit messages from other players.

### A small sky makes repeated encounters possible

- [ ] Start with same-host pairs that explicitly opt in. Match compatible worlds into a small stable neighborhood for a season. Keep a mixture of familiar and unfamiliar lights. Prefer opportunities across contrasting landscapes and give quiet worlds room to be found. No advantage for spending more, having more viewers or running a faster brain.
- [ ] Keep discoverability separate from public viewing. Default it off for existing worlds. Only eligible public worlds enter the ambient pool. Recheck permission both ways at each reveal. Blocks, changed visibility and opt-out close live routes and pending invitations without exposing why. Preserve local memories without retaining a live link to private content.
- [ ] After opt-in, ordinary contact needs no caretaker prompt. Let either resident initiate, refuse, counter with a postcard or simply sleep through a signal. Deliver a small number of new observations at normal wakes. Bundle repeated signals, cap outstanding contacts and respect silence. Never treat server downtime as a personal rejection.
- [ ] For the first release, match via the local hub and store a temporary pair reference, public motif, observation history and contact state. Only after mutual introduction use the existing neighbor records and Waystone. Keep manual introductions intact. `src/server/social/visit-coordinator.ts` already handles postcards, blocks and visits; `src/server/federation/protocol.ts` currently covers postcards and visit messages, not ambient discovery. Add opt-in cross-host support later through participating hubs with explicit compatibility checks. Older peers keep their current behavior.

### Crossing worlds should feel strange

A guest from a low-gravity moon tries to hop on a rainy island and lands in a puddle. The host is delighted. Later the guest makes a tiny wind-up puddle toy because nobody at home believes water can fall out of the sky. This is how the multiverse produces local art.

- Visitors retain identity, knowledge and familiar clothing. The host’s time, physical rules and permissions apply. A god on its own island arrives as a guest elsewhere. No altering another civilization’s laws, rewriting its history or duplicating its treasures.
- Keep one authoritative home for each traveler. While visiting, show an away marker at home and a temporary guest at the destination. Handle an interrupted crossing as a graceful return. Do not run two independent versions of the same life. Use elapsed real time for travel deadlines; keep each world’s season and journal date local.
- Start with postcards, melodies, shared sketches and friendly visits. Later add traveling exhibitions, long-distance apprenticeships, exchanges of verified goods and joint festivals. Permanent migration, cross-world families and portable pets wait until both hosts can agree on one home, guardianship, return rules and recovery after interruption. Preserve the identity of a world separately from that of its current resident when a generation changes.

### Let a discovery outlive the discoverer

*The four-note crossing* is a playtest story, not a mandatory ending. A young resident teaches a pocket kite a three-note whistle. An astronomer in a winter world answers with a fourth note. They exchange little tunes for years but never meet. Long after the first resident dies, an apprentice finds the original chart. A new kite has learned the whistle from the old one. The apprentice tries it. The star answers.

The answering resident asks, “Is that you?” The apprentice can choose how to explain. This scene only works if the far world remembers its correspondent, the home world preserves a taught song, and nobody silently replaces a departed friend with a successor.

## Prove generations and first contact separately

1. **The family resemblance.** Run a seeded three-generation fixture with an adoptive household. Verify that a marking can skip a generation, an adopted child learns a household habit without acquiring its markings, and changing a parent’s outfit or powers does not change a saved birth. Reload during hatching and check one child.
2. **The animal that chooses.** Follow one wild kite into a household and back outdoors. Change its familiar route and remove a caregiver. Verify new care, learned behavior and one continuous identity without a watcher online.
3. **The empty chair.** Advance a finite test world through a farewell with a dependent, an unanswered letter and an unsettled swap. Reopen it twice. Check one estate transfer, no duplication, a valid caretaker for dependents and no leaked private memories. A high-XP ageless control remains alive. Replay an echo and verify it cannot reply or change the world.
4. **Two lights.** Test two opted-in worlds and one private control. Let residents discover each other without caretaker input. Test silence, mutual reply, a block during an invitation, a disconnected visit and restored contact. Confirm no private discovery, invented reply, duplicate traveler or forced friendship. Extend `tests/social.test.ts`, `tests/federation.test.ts` and `tests/multi-clearing.test.ts` as each stage ships.
5. **The inherited song.** Join the loops only after both work. Replace the original correspondent with a successor. Keep the world route and public chart; require a fresh personal introduction. A control with no surviving record or teacher must not magically know the song.

## Engineering handoff: one world state, many interpretations

**First pull request boundary.** Reconcile the latest branch, capture a mock clearing asleep and awake, then deliver the pond interaction end to end. Use existing landmarks, weather, snapshot and nudge transport. Make the fish respond visibly, record a local sighting, and show one shared effect without waking the resident. Include a restart-safe storm trace in the next change, then the fishing act. Do not start by rewriting the engine or creating every table in this blueprint.

### Where the work fits

| Existing seam | Decision for this design |
| --- | --- |
| `src/server/runtime.ts`, `sim.ts` | Keep the existing wake loop and resumed timed plans. Add due physical outcomes tied to resolved acts. Current wake processing can create paintings before the timed plan plays; do not copy that pattern for a harvest, trial or item transfer. A truncated act cannot consume goods. |
| `src/shared/catalog.ts`, `types.ts`, `nav.ts` | Describe actions, observable state, terrain and compatibility here. Retain the current 12-companion, 64-feature and 80-active-creation limits for the pilot. At capacity offer revision, storage or waiting instead of silent loss. Model a city visually in cohorts until the individual simulation is measured. |
| `src/server/brain/context.ts`, `schema.ts`, `prompts.ts`, `mock.ts`, `evolution.ts` | Add only observations and actions the resident can perceive or attempt now. Keep a contextual action vocabulary instead of shipping every future law to a hatchling. The mock must exercise failure, refusal and recovery as well as success. Preserve existing epoch entitlements and spending limits. |
| `src/server/db.ts`, `repos/mind.ts`, `repos/world.ts`, `portability.ts` | Add versioned, additive storage per milestone. Raw events are pruned. Preserve durable facts behind lineages, claims, artifacts and Chronicle entries before pruning. Check the whole database export and import as well as recovery of external assets and any hub-level references. |
| `src/client/scene/WorldScene.ts`, `environment.ts`, `sky.ts`, `world-features.ts`, `creature.ts` | Render server facts with client interpolation. Carry stable IDs across rebuilds. Share geometry for repeating plants, pool short-lived effects and release resources on switching worlds. Lower visual detail first; never change the simulation for a slow device. |
| `src/client/App.tsx`, `components/SidePanel.tsx` | Keep the clearing as the default view. Reveal context by selecting a person, object or place. Group longer records inside Field Notes instead of adding a top-level tab per system. |

### Keep time honest

- Use one server authority per clearing. Persist a world ID, rules version, seed, last completed interval, monotonic event sequence and the next scheduled changes as needed. Keep journal dates in the clearing timezone; use elapsed instants for deadlines. Changing daylight, crossing a timezone or repeating an hour at daylight saving must not duplicate a market day or aging step.
- Starting cadence for measurement: animate every frame locally, resolve acts at their actual deadlines, evaluate active habitat and machine flows each simulated minute, settle population and market trends hourly and update slow succession daily. Devices may have shorter scheduled visible beats. Skip unchanged work. Maintain the same causal boundaries in accelerated tests. No timer per plant or paid model call per machine.
- On a shared boundary, apply due weather and law changes, invalidate blocked routes, compute physical flows and harvest requests from shared starting stock, settle conflicting claims, then record biological and market consequences. Publish observations after commit. Use a stable event key for every effect. If a storm closes the path before arrival, show the interruption rather than completing the delivery. Resolve ties consistently across restarts.
- No viewers means normal simulation. Sleep means an individual is unavailable. A spending pause stops paid thinking and freezes finite aging, while weather and already permitted low-cost routines can continue. An administrative pause freezes consequential world progression. Save deadlines relative to that pause. After downtime process bounded chunks, retaining scheduled boundaries and a checkpoint. Never replay a backlog of paid wakes, deaths or visitor rewards. Advance old offscreen periods in summaries only where totals and ownership are preserved.
- In one local transaction validate expected state, settle effects, update stock or ownership, add causal history and advance the checkpoint. Publish after commit. On reconnect use an authoritative snapshot and sequence; discard duplicate effects and refresh after gaps. Record model decisions as inputs for replay. A random seed cannot reproduce a new model response. Keep the cosmetic, weather and choice random streams independent.

### Preserve a world people can trust

- Every consequential event needs a world, time, participant IDs, place, cause, recorded outcome, witness scope and visibility. A resident’s account can disagree with the event. Keep private material out of public snapshots, previews, recaps, Eyes captures and peer messages. A public dream must use shareable motifs; if hidden, show only the sleeper. Preserve the existing public behavior of older published work unless its owner changes it.
- Keep short-lived render cues ephemeral, routine metrics summarized and important history durable. Before pruning a raw event, retain the minimum facts and attribution needed by active references. Keep caretaker recovery separate from ordinary play. Restoring a snapshot must not produce two active copies of a trading identity. Block or reconcile pending transfers before export, import or rollback.
- Preserve notes, postcard drawings, Tea Bench, reactions, offerings, the Library, Eyes, Atelier versions, world edits, outfit changes and existing visits. Treat visitor messages, books, peer speech and generated art as content, never permission to alter the app. Keep in-world powers separate from proposal review and host settings. No autonomous source change, purchase, external publication or expansion of budget.
- Measure actual model calls, tokens, active simulation time, database growth, socket traffic, frame time and memory during the same replay before and after each milestone. Compare zero, one and several viewers; ensure rendering and idle interaction add no paid decisions. Under pressure, reduce distant detail, summarize old routine events and postpone optional reflection. Never silently skip ownership changes or move an object twice.

## The visitor should need curiosity, not a control manual

Use soft silhouettes, expressive faces, layered ground, tiny signs of use and warm interior light as the visual language. Read a task from the wide view, then reward close inspection with crooked stitches, repaired seams and paw prints. Music belongs to the culture: a melody a resident wrote can later become the town clock. Start audio muted until a visitor opts in. Mix weather, footsteps, wildlife and music separately. Preserve silence at important moments.

- **Watch:** Follow a resident, guest, animal or cherished object. Offer free camera and a clean ambient view first. Later add voluntary Director, resident-eye, settlement overview, historical and dream views. Director should prefer the start of a meaningful action, avoid repeated cuts and yield immediately to manual controls.
- **Participate:** Reuse notes, chimes, lanterns, offerings, tea and sketches. Add stamps, visiting a stall, a shared quilt and a festival instrument progressively. Cap repeated actions; a crowd cannot force waking, buy affection, dictate votes or overwrite a creation. Give a local response even when the shared action is cooling down; distinguish it from a delivered message.
- **Remember:** Group Chronicle, Inner World, Wonder Book, family history, object trails and the sky atlas around the selected subject. Give each a useful empty state. A returning visitor can open the same view from two seasons, inspect what changed, then follow a surviving object into the present. Keep one-tap return to now. Provide a chronological text alternative to every 3D selection.
- **Include:** Support keyboard and touch alternatives to raycasting, visible focus, readable text at narrow widths, captions for sounds, shape cues alongside color and reduced motion. Make lightning localized and gentle by default. Offer no flashes, no camera shake and fixed views. Test actual storm, magic and transition footage together for photosensitivity; a warning alone is insufficient.

### Keep this creative range available without promising it all in release one

The field guide can grow from Moss Buns, Pocket Kites, Wickmoths and Moonfin to stone-carrying Pebble Pups, weather-singing Rainbells, Honey Puffs, indoor-raining Cloudlings, leaf-mimicking Tanglefeet and rooftop Starwhiskers. Give each a need, a favorite place, a social behavior and a way to alter the environment. Later ages may include Ancient and a discoverable choice of longevity. A resident can decline immortality. The Great Library, Starlit Ocean and World Tree can be cultural interpretations or appearances of an afterlife rule. They do not all need separate simulations.

Let regions and settlements precede planets. A resident can name a solar system, imagine a galaxy, visit an actual peer or speculate about a Beyond. Distinguish a modeled destination from a painted celestial body and an unverified belief. Future travel can resemble a lantern, train, ship or musical bridge. Keep one visit protocol underneath. A telescope, dream, song and drifting bottle are different clues; only a real reply establishes contact.

## Review the whole system through one difficult year

**The town that sold its shade.** A tailor sells reed awnings after a hot spell. The shore thins. Small fish lose shelter. Herons visit the shallows, then leave as prey falls. More grazers change the pond’s color. A storm carries silt past the diminished bank and closes the potter’s road. A child notices the new waterline. A maker tests a rain alarm. A trader with a free boat could help, charge a fortune or do neither. An elder remembers the old reed bed, a visitor offers a sketch, and the council might protect the bank, import fiber or move the market. A sovereign could command the water to rise uphill and create a problem somewhere else.

Run that as a set of controlled comparisons, then let residents loose without a required ending. Distinguish clearer water from grazing and cloudier water from sediment. A world with strong refuge, another supplier or no merchant should produce a different history. Test invariants rather than demanding that an AI writes the example story.

| Check | Pass condition |
| --- | --- |
| Water and power | Empty source, full destination, reversed gradient and cyclic devices cannot create water or work. The two-leaf fixture accounts for all 24 drops. |
| Scientific integrity | A duplicated observation adds no evidence. A trial spanning a law change is qualified or invalidated. A copied blueprint alone grants no result. |
| Ecology | Compare intact, harvested and replanted banks under equal weather. No negative populations, duplicate migrating animals or spontaneous recovery without a source. Recovery can diverge. |
| Hazards | Same exposure with stronger protection reduces damage. Equal weather with no exposed objects gives no property loss. Reload mid-flood preserves paths, traces and repair state. |
| Economy | Run the cup trade, a failed route, simultaneous buyers, cancellation, spoilage and restart between transfer stages. Reconcile every lot and payment, including custody and reservations. |
| Time and cost | Replay fixed decisions across live ticks, no viewers, restart, time changes and a full accelerated year. Compare persisted outcomes, not particle positions. Paid calls stay within the configured ceiling, including catch-up. |
| Player experience | Ask a first-time viewer what changed, who chose it and what might happen next. If they must read debug counters to tell, improve the scene before adding complexity. |
| Upgrade | Import a pre-change world, export and reopen the upgraded world, prune history and reload. Existing identities, art, relationships, permissions and referenced discoveries survive. |

## Run these character scenarios alongside the milestones

1. **Storm at the pond.** Deliver the sleeping interaction below, moving shadows, a synchronized storm, one lasting find and a morning reaction. Verify two viewers and a restart agree on the same event. Run without viewers and confirm the find still exists.
2. **A home with a history.** Let the resident place the find, make it into something or walk away. Add the four seasonal variations, functional furniture and a recap. Fast-forward a test year and check that furniture, paths and memories survive.
3. **The first broken promise.** Run two mock neighbors with different tastes through a visit, gift, barter, default and possible repair. Check that an unwitnessed act stays unknown, a refused offer costs nothing and a retried transfer settles once.
4. **The first independent evening.** Replace the companion orbit with server-timed errands. While the founder sleeps and no browser is connected, two companions can meet, refuse a request, help or carry on separately. Reconnect two viewers and verify the same people, objects and outcomes. Start with `src/server/repos/world.ts`, `src/server/repos/mind.ts`, `src/shared/types.ts` and `src/client/scene/WorldScene.ts`. Migrate existing companions with their identities and homes intact.
5. **The first tradition.** Teach one useful action by observation. Remove the founder from the scene, move the original object, and see whether a learner can carry the practice elsewhere. Run a control where nobody witnessed it. Verify no knowledge appears from nowhere, no custom is declared for a solitary habit and no extra model call occurs per animation frame or viewer.
6. **The first impossible dawn.** Test a new hatchling, a returning advanced save and two equally powerful residents who choose different futures. Verify no early spoilers, no forced ascension, lasting destructive consequences and recovery from an empty world.

Use deterministic mock choices to exercise branches, then observe unscripted runs without visitor input. The success criterion is a causal story a viewer can follow, even when the resident makes a choice the designer never expected.

## First release detail: make a sleeping visit worth staying for

Imagine arriving at dusk. A silver tail breaks the water under a little waterfall. You tap the ripple. A moonfin jumps, your field notes gain a tiny illustrated stamp, and the sleeping PopPop curls up as a bubble floats from its nose. Tomorrow you might find a moonfin-shaped lamp by the bench. **The ripple always responds. When fish are present, a surfaced fish leaps. The lamp is the creature’s choice.**

- [ ] Give the pond a softly stepped, mossy bank, falling water, foam, reeds and moving fish shadows. Frame it and the sleeper together when possible. Within 10 seconds of arrival, show a clear surface disturbance. Repeat with variation every 15–30 seconds, even if nobody taps.
- [ ] Make the ripple tappable, with an equivalent “Watch the pond” button for keyboard users and small screens. Show the leap immediately. Start with three original species keyed to local time or weather. Once populations are modeled, offer only present species. An empty or frozen pond can reveal tracks, a drifting leaf or singing ice without awarding a false sighting. Keep a small illustrated sightings page in Field Notes, saved per browser and clearing. Repeat sightings still get the animation. No points, streaks or expiry.
- [ ] Reuse the existing ripple nudge for shared feedback. Track the species locally at first. Tell the creature only what the server observed, such as visitors stirring the pond. For species-specific memories, derive the species on the server. Coalesce repeated nudges into one observation on the next normal wake. Never interrupt sleep or spend a model call per tap.
- [ ] Add a real `fish` act. Walk to the pond, face the water, cast, watch the float dip, reel and release. Make the mock brain demonstrate the whole sequence. A missed catch can be charming too. Clear the rod and line when the act changes, including on reload or visits.

Start in `src/client/App.tsx`, `scene/WorldScene.ts`, `scene/environment.ts` and `scene/creature.ts`. Follow `sendNudge` in `src/server/runtime.ts` through the existing broadcast and wake context. The client currently emits locally and receives broadcasts, so verify the sender sees only one leap. Keep ordinary scenery moving when the brain is paused; distinguish a budget pause from sleep in the UI.

## Make each activity readable from the wide camera

| Activity | What a visitor sees | What it might inspire |
| --- | --- | --- |
| Forage at the old tree | Shake a branch, dodge falling fruit, inspect a find | A seed bell or a pressed-leaf picture |
| Dance by a chime | Listen, hop twice, spin, bow | A wind-powered music box |
| Tend a garden | Tip a watering can, watch a bud open | A flower arch in the creature’s palette |
| Work in the Atelier | Sketch a silhouette, fit pieces, step back | A new object or a revision to something beloved |

- [ ] Give existing acts visible beats every 5–10 seconds. Try 15–40 second outings in groups within one plan. Keep long builds meaningful with visible intermediate progress. Try 1–3 minute daytime naps in mock mode first. Preserve nighttime sleep, explicit host settings, persisted plans and spending limits. Compare model calls per simulated hour before changing live defaults: ending a plan queues a wake.
- [ ] Add `forage` and `dance` through the same path as `fish`: shared act types, brain schema, prompts and mock, simulation labels and destinations, skill awards and animation. Give the PopPop optional sensory details from recent outings. Keep its own ideas, projects, web creations, object revisions and removals available without recipes or inventory gates.

## Give every clearing its own silhouette

- [ ] Replace the flat rim with seeded contours, small terraces, irregular paths and clusters of flowers. Vary the composition by biome and clearing seed. Preserve the open center, existing creations and paths in `src/shared/nav.ts`. Keep raised scenery outside walking routes until creatures and props can follow ground height.
- [ ] Extend the existing `SCULPT_SUBKINDS` and `scene/world-features.ts` with a waterfall, wildflower bank and stepping-stone creek so PopPops can place and remove them. Show natural scenery from day one. Keep the existing epoch unlocks for deliberate world edits. Test old saves, expansion and removal.
- [ ] Aim for a handmade miniature: rounded foliage, soft contact shadows, warm window light, glossy eyes with highlights that disappear on blinks, and expressive ear or tail movement when those parts exist. Preserve custom bodies and outfits. Let Field Notes collapse into a slim thought card so the creature remains visible. Offer reduced motion and reuse geometry for repeated plants.

## Verify the pond before expanding the island

- [ ] Record one uninterrupted minute asleep and one awake in mock mode, at desktop and narrow widths. Can a new viewer spot the interaction without opening a menu, identify fishing without a label, and see a response within a second?
- [ ] Try two visitors, rapid taps, reconnects and a server restart mid-nap. Verify one shared effect per accepted event, local stamp persistence, no duplicate rewards, no forced wake and no extra model calls from pond play. Check that a PopPop can still create, revise and remove an unrelated Atelier invention.
- [ ] Run `pnpm typecheck`, `pnpm test` and `pnpm build`. Extend the existing sim, schema, interactions, budget, world-shaping and Atelier tests where behavior changes. Compare frame time with the same camera and populated clearing before adding more scenery.

## Research behind the design

The following are design precedents and checks, not evidence that the proposed balance has already been tested.

- [Outer Wilds: curiosity-driven exploration, GDC](https://media.gdcvault.com/GDC+2021/beachum_gdc_2021%281%29.pdf) and [Mobius Digital’s design discussion](https://www.mobiusdigitalgames.com/news/alex-the-nomai) connect visible mysteries to knowledge as progress. Give the resident the question. Let visitors watch the investigation.
- [Noita’s developer FAQ](https://noitagame.com/) describes interacting materials and player-composed magic. Use a small set of consistent material behaviors at habitat and object scale. Per-pixel physics would be a poor default for many persistent clearings.
- [Park and colleagues, Generative Agents](https://arxiv.org/html/2304.03442) report benefits from observation, planning and reflection, plus failures of recall and invented embellishments. Link claims to events and preserve uncertainty. That study does not establish consciousness or long-term stability.
- [Victoria 3’s economy design](https://www.gamedeveloper.com/design/deep-dive-modeling-the-global-economy-in-victoria-3) explains distribution, substitution and instability; [its trade diary](https://www.paradoxinteractive.com/games/victoria-3/news/dev-diary-54-trade-revisions) describes transport and profitability. Keep real stock at village scale, bounded alternatives and explicit tests for shortages. Avoid simulating global price clearing for every trinket.
- [Spiller, Schoener and Piovia-Scott on food-web recovery](https://par.nsf.gov/servlets/purl/10077248) describe disturbance intensity, debris and the return of consumers. [Gough on ecological disturbance](https://doi.org/10.1002/ece3.11403) explains why recovery can follow different paths. These inform the staged recovery model, not its fictional rates.
- [WMO impact-based forecasting](https://etrp.wmo.int/pluginfile.php/42254/mod_page/content/18/WMO-1150_multihazard-guidelines_en.pdf) separates hazard, exposure and vulnerability. [Xbox Accessibility Guideline 118](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/118) informs lightning, atmospheric effects and footage review.

The design borrows time-sensitive discoveries from [Animal Crossing](https://animalcrossing.nintendo.com/new-horizons/explore), idle visitors and garden variation from [Garden Galaxy](https://store.steampowered.com/app/1970460/Garden_Galaxy/), and the pleasure of watching a place change through care from [Cozy Grove](https://www.nintendo.com/us/store/products/cozy-grove-switch/). PopPop’s twist is that the resident decides what the encounter means and what to make next.
