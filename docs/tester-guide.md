# Tester guide

Welcome! You are testing **Dazu Errands**, an errand and delivery service for Nairobi. **Everything is pretend**: the money is fake, nothing real is bought or delivered, and the data may be wiped at any time.

## What you need

- An Android phone with Chrome (two phones is best: one for the customer, one for the runner).
- Only one phone? Use one normal Chrome tab for the customer and an **Incognito** tab for the runner. They keep separate logins.
- Allow **Location** when Chrome asks. Runners and the "Use my location" button need it.
- Optional: tap **Install app** on the home page to add Dazu to your home screen.

## Logging in (no real SMS)

Enter a phone number, tap **Send me a code**. In demo mode the code is **shown on screen**: tap **Fill it in**, then **Continue**. You land on the right screen for your role.

### Ready-made accounts

| Role | Name | Phone | Notes |
| --- | --- | --- | --- |
| Admin | Dazu Admin | `0722 000 000` | Sees everything |
| Customer | Wanjiku Kamau | `0700 000 001` | Also customers `…002` to `…005` |
| Runner, **tier 3** | Kevin Njoroge | `0711 000 001` | Can carry high-value items |
| Runner, tier 2 | Mercy Wambui | `0711 000 002` | |
| Runner, **tier 3** | Samuel Kiprop | `0711 000 003` | |
| Runner, tier 1 | Faith Muthoni | `0711 000 004` | Normal jobs only |
| Runner, tier 2 | Hassan Abdi | `0711 000 005` | |
| Runner, **tier 3** | Joyce Akinyi | `0711 000 006` | |
| Runner, tier 1 | Dennis Maina | `0711 000 007` | |
| Runner, **tier 0** | Lucy Chebet | `0711 000 008` | Not verified yet: cannot go online |

Or create your own: **I'm new** → your name → pick Customer or Runner.

**Tiers:** 1 = ID checked, 2 = also has a guarantor, 3 = also has police clearance. Tier 3 runners can carry high-value items.

## How to set the scene (read this once)

For a job to reach a runner, **the runner must be online and close to the pickup**:

1. Runner phone: open **Jobs**, switch **Online** on (allow location). Keep the screen on and the app open. Phones pause apps in the background and the runner then stops receiving jobs.
2. Customer phone: when you pick the **Pickup** on the map, tap **Use my location** if the runner is standing next to you. Runners within 10 km of the pickup are considered. The nearest is offered the job first, for 3 minutes.

---

## Scenario 1: A normal delivery

1. **Runner** (e.g. Kevin): go **Online**.
2. **Customer** (Wanjiku): **Request an errand** → *Parcel delivery*, a short description, tap the map for **Pickup** and **Drop-off**, type a landmark for each, enter a receiver phone (any, e.g. `0722 000 222`). The price appears.
3. Tap **Pay with M-Pesa**. On the next screen use the yellow **Demo panel** → **Approve payment**.
4. **Expected (customer):** you land on the tracking page. It shows a big **Delivery PIN** (4 digits) and "Waiting for a runner to accept".
5. **Runner:** a **New job offer** card appears with a countdown. Tap **Accept**.
6. **Expected (customer):** within a few seconds the page says "Runner on the way to pickup" and shows the runner's name and tier badge. The map shows the runner.
7. **Runner:** tap **I've arrived at pickup** → take the **pickup photo** → **Item picked up** → **Start delivery** → **I've arrived at drop-off** → take the **drop-off photo**.
8. **Runner:** ask the "receiver" (the customer) for the PIN, type it, tap **Confirm delivery**.
9. **Expected (customer):** "Delivered: please confirm". The photos are visible. Tap **Confirm delivery and pay runner**.
10. **Expected:** the job shows **Completed**. Leave a star rating. On the runner phone, **Earnings** now shows the runner's share (the price minus Dazu's 15% fee).

## Scenario 2: Wrong PIN

1. Repeat scenario 1 up to the drop-off (step 7).
2. **Runner:** type a **wrong** PIN and tap **Confirm delivery**.
3. **Expected:** a red message "Wrong PIN (4 attempts left)". The job stays at the drop-off; nothing is paid.
4. Try wrong PINs until it says the delivery is **locked** (5 wrong attempts). Then even the right PIN is refused and an admin has to help (the customer can report a problem).
5. With attempts left, enter the **right** PIN: delivery goes through.

## Scenario 3: A high-value job (tier 3 runners only)

1. **Runner A** (tier 1, Faith `0711 000 004`) and **Runner B** (tier 3, Kevin `0711 000 001`): both go **Online**. Put Faith physically nearer to the pickup if you can.
2. **Customer:** request an errand and tick **High-value items (KES 10,000 or more)**. Pay with the demo panel.
3. **Expected:** only **Kevin** receives the offer, even if Faith is nearer. Faith sees nothing. The admin's *Live jobs* list shows the job flagged **HIGH VALUE**.
4. Without any tier 3 runner online the job ends up as **No runner found** (the customer can cancel for a full refund).

## Scenario 4: Cancel and refund

1. **Customer:** request an errand and pay (demo panel → Approve).
2. While it says "Waiting for a runner to accept" (or after a runner accepted but before pickup), tap **Cancel errand** → **Yes, cancel**.
3. **Expected:** status **Cancelled** with "Your payment of KES … was refunded". If a runner had the offer, it disappears from their screen.
4. Also try: pay with the demo panel → **Decline**. **Expected:** "Payment not completed", no job is created, no money is held.
5. After the runner has **picked up** the item, Cancel is no longer offered. Use **Report a problem** → tick **Hold the payment** instead; the admin decides in *Safety → Disputes* (refund the customer or pay the runner).

## Scenario 5: Panic alert

1. As a **customer** with a job under way (runner accepted), or as a **runner** with a job, scroll down and tap **Emergency / Panic** → **Yes, send alert now**. Allow location.
2. **Expected:** "Alert sent. Our team has been told."
3. **Admin** (`0722 000 000`) → **Safety**: the alert is at the top, in red, with the person's name, phone number (tap to call) and a map pin. Tap **Acknowledge** (turns amber), then **Resolve** (or **False alarm**).
4. **Expected:** resolved alerts leave the open list.

## Bonus scenarios

- **New runner joins.** Sign up as a Runner → **Verification** tab: upload an ID photo and a selfie (any photos), add a guarantor, upload a police certificate. The runner sees *Pending verification*. As **Admin** → **Verify**: open the documents, **Approve** each. The runner now shows **Tier 3** and can go online. (Approve only ID + selfie to get Tier 1.) Reject one with a reason to see the runner's message.
- **Share with someone you trust.** On a customer's tracking page tap **Create tracking link**, send it on WhatsApp. The other person opens it **without logging in** and sees status, map and progress, but no phone numbers, PIN or price. **Stop sharing** kills the link.
- **Runner ignores the offer.** Accept nothing for 3 minutes: the job moves to the next nearest runner (the app checks every 15 seconds). With nobody left it shows **No runner found**.
- **Reset everything** (admin only, **More → Reset demo data**): deletes all test data and recreates the accounts above. Everyone has to sign up again.

## What to look for, and how to tell us

Anything confusing, slow, ugly, or broken counts. Please note: **which phone and Chrome version, which screen, what you tapped, what you expected, what happened**, and a screenshot if you can.

Particularly interesting: Does the runner reliably receive offers? How long does it take for the customer's screen to update? Is the camera easy to use? Is anything unclear in the wording? Did the app feel fast on mobile data?

## Known limits (not bugs)

- Money and SMS are pretend. There is no real M-Pesa.
- Runners must keep the app open and the screen on; closing it stops location sharing and offers (a real app would use background location).
- Maps need an internet connection; if tiles look grey, wait a moment or zoom.
- Pictures and documents may disappear when the test server is redeployed.
- English only for now.
