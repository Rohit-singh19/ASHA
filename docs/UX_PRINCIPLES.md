# UX principles

Why the screens look and behave the way they do. Two users, two very different rooms.

## The ASHA: one thumb, bright sun, little reading

- **Voice first, one decision per screen.** The home screen is a single mic. Everything
  else is secondary and reachable by icon.
- **Icon plus word, always.** Colour is never the only signal. Blue means the app is
  listening or acting, green means done and safe, amber means waiting, red means danger.
- **Targets of 64 px or more**, haptic and sound feedback on every press, reduced motion
  respected.
- **Show progress as slots, not forms.** During a visit the screen shows what has been
  heard (BP, weight, swelling) and what is still missing, so she can see the assistant
  understood her.
- **Read back before saving**, with a 10-second undo after. Mistakes are cheap to fix.
- **Be honest about the network.** "The ANM has been told" appears only after the server
  confirmed it. Otherwise the screen says the visit is saved on the phone and will go when
  there is signal.
- **Danger is never silent.** A danger sign gets its own full-screen moment, a spoken
  warning, a one-tap call to the ANM, and an SMS fallback.

## The phone app is shaped like the apps she already knows

The ASHA app borrows its structure from chat apps, because that is the interface a first-time
smartphone user has already learned:

- **A tab bar with a raised microphone in the middle.** Home, list, money, settings, and the
  mic is always one thumb away. No hidden menus.
- **The visit is a chat.** Her words on the right, the assistant's on the left, a small card
  above that fills in as she speaks. A message box at the bottom: with nothing typed the round
  button is a microphone, as she types it becomes "send", exactly as in a chat app.
- **Yes and No are two big buttons**, not a sentence to say, whenever the answer is yes or no.
- **While she talks, a quiet wave** moves with her voice (it never goes flat, so she can see the
  phone is listening even in a pause), with one sentence ("Go ahead, I am listening") and one
  button to finish. It stays still for anyone whose phone asks for reduced motion.
- **Emergency is a white pill with a red cross and a word**, in the same corner of every screen.
- **Plain words.** Task names say "Pregnancy check-up", not `anc_visit`. Undo says "Made a
  mistake? Take it back". Switches say what they do ("Show on screen only").
- **Full screen on a phone** (safe-area aware, no horizontal scroll, 16 px gutters); a
  phone-sized column on a laptop. The ANM and admin desks collapse to a scrolling tab strip.

## The ANM: many people, one screen, minutes matter

- **Triage order, not a list.** Urgent first, then the alert that has waited longest. Each
  card shows the readings behind the alert, so most can be judged without opening anything.
- **Waiting time is the main number.** A card turns "late" past a prototype service level
  (15 minutes urgent, 60 otherwise; to be set with the programme).
- **Live, and honest about it.** A status light shows whether the live line is up. If it
  drops, the page polls every 30 seconds and says so.
- **Noticed when she is elsewhere.** A new alert plays a short chime and puts the open
  count in the browser tab title.
- **Optimistic, but reversible.** "Mark handled" moves the card at once; if the server
  refuses, the card comes back with a message.
- **History in context.** Clicking a name opens a drawer with BP and weight over time, with
  the 140/90 lines drawn, and a table view for anyone who cannot rely on colour or hover.

## The admin: powerful, so slow down

- A second code (PIN) in front of anything that changes how health data is processed.
- A simulator beside the routing rules, so a change can be tried before it matters.
- Every save keeps a version; restore creates a new one.
- The clinical review status of the danger rules is stated on the Safety page, in words.

## Charts

Thin lines, a quiet grid, labelled ends, a legend whenever there are two series, hover
detail, and a table view. Status colours are reserved for status. The orange series colour
fails contrast against white for text, so values are always printed in ink and a table view
is always one click away.
