# Design

Approved visual and interaction rules for Queue Arcade.

## Visual identity and layout

- Keep the Dota-inspired visual identity, existing fonts, and selected-answer stripes.
- Gameplay controls must not shift position as clues unlock or phases change.
- Put compact input guidance before answer boards. Hide the guidance after locking an answer, while keeping its layout space so nothing moves. Order Up keeps a single local instruction.
- The round header owns live worth and generic lock status. Keep the hidden helper's layout slot after locking, and keep named selections beside their controls.
- Keep smaller artwork in Spell Link and Aghanim's Lab so the opening clue stays readable and answer controls stay still.
- No separate help page. Local labels, controls, and keyboard practice lessons must explain how each round works.
- Do not add fake activity, testimonials, or unverified player-count claims.

## Room split and reveals

- Public room counts and answer splits live in one place, the Room split card. Improve its placement rather than repeating those figures elsewhere in public UI.
- Private parties have no side rail and keep inline answer shares.
- Hero reveals show named correct and chosen cards. Party reveals also keep every voted hero and its inline share.
- Order Up shows the player's submitted sequence only when it differs from the correct sequence.
- Shopkeeper reveals hide the inactive item catalog and keep submitted and correct compositions, repeated ingredients, included recipe scrolls, and every positive party share. Answering and locked controls keep their geometry.
- Show speed and clue-penalty parts as included in the awarded total, with the crowd multiplier applied.

## Party setup and phone layout

- Keep one final Create action after party settings in reading and Tab order. Keep it fixed during scrolling, with bottom padding and focus margins that protect the last settings row.
- Give spare phone height to the party player list while keeping Start and chat in steady positions as player counts change.
- Put the roster overflow cue in the Players heading so player names stay uncovered and native scrolling works in short windows.

## Entry wait and hard boundaries

- When entry-wait polling fails, replace the numeric countdown with unknown-time dashes. Restore timing only from the next server response, and keep practice available.
- Preserve server-owned timing, hidden answers until reveal, scoring formulas, and the [feedback sound contract](docs/feedback-sounds.md).
