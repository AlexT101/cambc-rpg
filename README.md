# Pantheon Postmortem RPG

![Prism under Ryth's Sky Beams in the coliseum, in the bracket reset against Mite](docs/screenshots/hero.png)

Our team finished 1st of 831 at **Cambridge Battlecode Autumn 2026**. Instead of writing a traditional postmortem, I opted to make a small open-world retro RPG built using the game's own art.

**Play it at [cambc.alext.app](https://cambc.alext.app/)** *(keyboard and mouse required)*.

You play Prism, the champion at the core of our winning strategy, and walk her across floating islands over a dark void. You'll learn more about our team as you explore the world and play minigames, battle our rivals in boss fights, and interact with exhibits and NPCs.

You can also check out our competition repo to see our bot code: [AlexT101/cambc-autumn](https://github.com/AlexT101/cambc-autumn).

## The islands

Five islands surround a small start islet, each in one of the game's themes: a meadow heartland, a glacier, an autumn crescent, a barren mesa and the slate shoals. Wolves, elks, golems and a Monolith sleep in camps across them, as they do in the game. Clearing a camp pays out its gems and gold, and you can tribute your gems at the altar.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/coliseum.png" alt="The coliseum on its inner isle"></td>
<td width="50%"><img src="docs/screenshots/west-crescent.png" alt="The lab on the west crescent"></td>
</tr>
<tr>
<td>The coliseum, on an inner isle ringed by a chasm and reached by one causeway.</td>
<td>The lab, in the north of the west crescent.</td>
</tr>
<tr>
<td><img src="docs/screenshots/glacier-golem.png" alt="Barrage on a golem on the glacier"></td>
<td><img src="docs/screenshots/monolith.png" alt="The Monolith in its walled court on the mesa"></td>
</tr>
<tr>
<td>Barrage on a golem on the north glacier.</td>
<td>The Monolith, in its walled court on the east mesa.</td>
</tr>
<tr>
<td><img src="docs/screenshots/cave-mouth.png" alt="The cave mouth and its sleeping cats"></td>
<td><img src="docs/screenshots/teleport.png" alt="Prism beaming out by the start islet's signpost"></td>
</tr>
<tr>
<td>Three cats sleep around BattleCats' cave on the mesa. You can pet them.</td>
<td>T opens a teleport menu. The champion beams out in a column of light.</td>
</tr>
</table>

## The rooms

Each building opens into a room about one part of how we won.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/war-room.png" alt="The war room's map table"></td>
<td width="50%"><img src="docs/screenshots/workshop.png" alt="A finished map on the workshop's easel"></td>
</tr>
<tr>
<td><b>The war room.</b> Paint a map on the table and our bot's own draft code, compiled to WebAssembly, picks a team for it. Bronze statues of the picks stand on the dais, and hovering one says why it was picked.</td>
<td><b>The painter's workshop.</b> Our map generator, as it was at the end of the competition, paints maps live on an easel, stage by stage, and the sign says why it kept or threw out each one.</td>
</tr>
<tr>
<td><img src="docs/screenshots/combat-arena.png" alt="A replayed fight in the Combat Arena"></td>
<td><img src="docs/screenshots/lab.png" alt="The lab's machine running"></td>
</tr>
<tr>
<td><b>The Combat Arena.</b> Real fights from our International qualifiers and Finals games, replayed on a model of their map for a crowd that bets on them.</td>
<td><b>The lab.</b> Pull the lever and the machine runs one of our tested changes, then shows its card: what it was, its win rate and what it was measured against.</td>
</tr>
<tr>
<td><img src="docs/screenshots/hall-of-banners.png" alt="The hall of banners"></td>
<td><img src="docs/screenshots/museum.png" alt="The museum's dais"></td>
</tr>
<tr>
<td><b>The hall of banners.</b> The finals' sixteen teams, each banner with the team's placing, seed and series against us. It opens only once Mite is beaten.</td>
<td><b>The museum.</b> Exhibits from the game and from our season, each with a plaque.</td>
</tr>
<tr>
<td><img src="docs/screenshots/garage.png" alt="The garage at night"></td>
<td><img src="docs/screenshots/arcade.png" alt="The arcade"></td>
</tr>
<tr>
<td><b>The garage.</b> Where our bots were built and run: the runner, the server, the terminals, and the heads of our five main bots.</td>
<td><b>The arcade.</b> Five cabinets, each a minigame, with a high-score board over the desk.</td>
</tr>
</table>

## The arcade

<table>
<tr>
<td width="50%"><img src="docs/screenshots/hedge-garden.png" alt="The Hedge Garden"></td>
<td width="50%"><img src="docs/screenshots/deep-mine.png" alt="The Deep Mine"></td>
</tr>
<tr>
<td><b>The Hedge Garden.</b> Sneak past patrolling guards to a gem cache and back out. Walls and bushes block their sight.</td>
<td><b>The Deep Mine.</b> Go down floor by floor against tougher monsters, and choose when to bank your score.</td>
</tr>
<tr>
<td><img src="docs/screenshots/dash-gauntlet.png" alt="The Dash Gauntlet"></td>
<td><img src="docs/screenshots/mirror-hall.png" alt="The Mirror Hall"></td>
</tr>
<tr>
<td><b>The Dash Gauntlet.</b> A time trial as Vendetta over islands and holes. Breaking a gem cluster readies the next dash.</td>
<td><b>The Mirror Hall.</b> Walk Cassi, and Issac takes the mirrored step. Get both onto their pads at once.</td>
</tr>
<tr>
<td><img src="docs/screenshots/tactics-table.png" alt="The Tactics Table"></td>
<td></td>
</tr>
<tr>
<td><b>The Tactics Table.</b> A turn-based puzzle on a small board, under the game's real rules.</td>
<td></td>
</tr>
</table>

[docs/MINIGAMES.md](docs/MINIGAMES.md) has the rules and design of each.

## Boss fights

Three teams from the finals wait as bosses. Each is scripted from what our replay studies found that team doing. The first time you come close to one, a draft-style reveal plays with the team's splash art.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/mite-reveal.png" alt="Mite's reveal"></td>
<td width="50%"><img src="docs/screenshots/mite-feathers.png" alt="Mite's feathers fanning across the coliseum floor"></td>
</tr>
<tr>
<td><b>Mite</b> (2nd) fights in the coliseum. They beat us 11–10 in the upper semifinal; we beat them 12–9 in the grand final and 14–7 in its reset.</td>
<td>Mite plays Vesper Vale, fanning warned feathers across the floor and grabbing gold for Greed stacks.</td>
</tr>
<tr>
<td><img src="docs/screenshots/mite-champions.png" alt="The win over Mite"></td>
<td><img src="docs/screenshots/fish.png" alt="Fighting Intercontinental Fish in the autumn thicket"></td>
</tr>
<tr>
<td>Knock Mite out once and the bracket reset starts, at night by torchlight, with Ryth joining. Win that and the gate to the hall of banners opens.</td>
<td><b>Intercontinental Fish</b> (3rd) ambush you in a thicket on the west crescent: Cassi hides in the bushes while Issac and Heart of Ruin close in.</td>
</tr>
<tr>
<td><img src="docs/screenshots/battlecats.png" alt="Heart of Ruin slamming down in the BattleCats cave"></td>
<td><img src="docs/screenshots/battlecats-beam.png" alt="BattleCats' Prism beaming the player"></td>
</tr>
<tr>
<td><b>BattleCats</b> (5th–6th) hold a cave. Heart of Ruin slams down on whoever comes near, and each slam brings rocks down from the roof.</td>
<td>Their Prism mines gem clusters and keeps every gem, so the longer you leave her alone, the harder she hits.</td>
</tr>
</table>

## Mechanics

The sprites, attacks and abilities match the game, while the rules bend wherever playing it exactly would feel wrong: no turn-by-turn stepping or real damage numbers.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/fog-of-war.png" alt="Fog of war around the koi pond"></td>
<td width="50%"><img src="docs/screenshots/fog-mesa.png" alt="Fog of war on the mesa"></td>
</tr>
<tr>
<td colspan="2"><b>Fog of war.</b> The islands start hidden and open up around you as you explore. What you've seen stays open, across visits too.</td>
</tr>
</table>

**Abilities.** Any of the twelve champions can be played (C), each with the game's basic attack and its own kit on right-click, Q and E. Here they are zoomed in (+) on the camps.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/ability-barrage.png" alt="Prism's Barrage"></td>
<td width="50%"><img src="docs/screenshots/ability-prism-beam.png" alt="Prism Beam"></td>
</tr>
<tr>
<td>Prism's Barrage lands with a shockwave.</td>
<td>Prism Beam. Every gem Prism carries makes her spells hit harder, as her passive does in the game.</td>
</tr>
<tr>
<td><img src="docs/screenshots/ability-star-shower.png" alt="Stellar's Star Shower"></td>
<td><img src="docs/screenshots/ability-stellar-beam.png" alt="Stellar Beam"></td>
</tr>
<tr>
<td>Stellar's Star Shower.</td>
<td>Stellar Beam.</td>
</tr>
<tr>
<td><img src="docs/screenshots/ability-sky-beams.png" alt="Ryth's Sky Beams"></td>
<td><img src="docs/screenshots/ability-blue-blast.png" alt="Cassi's Blue Blast"></td>
</tr>
<tr>
<td>Ryth's Sky Beams.</td>
<td>Cassi's Blue Blast, with Issac at her side.</td>
</tr>
<tr>
<td><img src="docs/screenshots/ability-dash-slam.png" alt="Heart of Ruin's dash slam"></td>
<td><img src="docs/screenshots/ability-slash.png" alt="Marcella's Slash"></td>
</tr>
<tr>
<td>Heart of Ruin's dash slam.</td>
<td>Marcella's Slash.</td>
</tr>
<tr>
<td><img src="docs/screenshots/ability-shield.png" alt="Varg's shield"></td>
<td><img src="docs/screenshots/ability-heal.png" alt="Willow's heal"></td>
</tr>
<tr>
<td>Varg's shield, a bubble that takes damage first.</td>
<td>Willow heals herself.</td>
</tr>
</table>

**Warnings.** Heavy blows are marked on the ground first: the struck tiles are outlined in red and fill in over the windup, then the blow lands on whoever still stands there. Camps fight back as they do in the game, and a golem's rock and a Monolith's beam can be dodged this way.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/warning-golem.png" alt="A golem's rock about to land on a warned tile"></td>
<td width="50%"><img src="docs/screenshots/warning-monolith.png" alt="The Monolith's beam down its warned line"></td>
</tr>
<tr>
<td>A golem's rock in flight to the warned tile.</td>
<td>The Monolith's beam down its warned line.</td>
</tr>
</table>

## Controls

<table>
<tr>
<td width="50%"><img src="docs/screenshots/controls.png" alt="The Controls page from the Escape menu"></td>
<td width="50%"><img src="docs/screenshots/champions.png" alt="The champion select"></td>
</tr>
<tr>
<td>Escape opens the menu, and its Controls page lists every key.</td>
<td>C opens the champion select.</td>
</tr>
</table>

## Easter eggs

<table>
<tr>
<td width="50%"><img src="docs/screenshots/koi-pond.png" alt="Koi rising to Prism at the koi pond"></td>
<td width="50%"><img src="docs/screenshots/the-core.png" alt="The Core on the glacier"></td>
</tr>
<tr>
<td><b>The koi pond</b> on the west crescent. Stand still at the shore and the nearest koi swim over and surface facing you.</td>
<td><b>The Core</b> stands on the land farthest from the spawn on foot, on the glacier's east lobe.</td>
</tr>
</table>

## Running it

```sh
npm install
npm run dev     # http://localhost:5173
npm run build   # release build into dist/
```

It's built with [PixiJS](https://pixijs.com/) v8, React and Vite. Thank you to the organizers of [Cambridge Battlecode](https://2026a.battlecode.co.uk/) for the design assets and inspiration.
