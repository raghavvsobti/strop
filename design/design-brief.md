# Strop design brief (shared by all design agents)

## Product
Strop is a white label salon and barbershop platform. One platform, many salons. Each salon gets a branded customer booking app, a barber app, an admin console (web and desktop) and a booking website. "Strop" is a working name.

Roles: platform owner, salon owner, salon admin, barber, customer.

Core jobs:
- Customer: pick a barber or "any barber", pick a service (cut, beard, cut + beard), see real open times based on salon hours and barber shifts, book, reschedule, review the visit (separate ratings for cut, beard, service).
- Barber: see today's chair schedule, check customers in, see earnings and ratings.
- Salon admin and owner: live calendar across barbers, add walk-ins, manage barbers and shifts, track income, read reports, evaluate barbers, set branding and theme.

Demo tenant for all mockups: a fictional shop, "Halden Barber Co." Barbers: Idris, Tomas, Kenji, Rafael. Currency: USD. Do not invent statistics, awards, customer counts or testimonials. Sample data inside app screens (a booking, a day's income) is fine since it is plainly demo data. Unknown business facts on marketing surfaces become placeholders like [YOUR PRICE].

## Concept: The Line
A barber's craft is lines: comb teeth, clipper guards, a fade, a razor edge, a parting. The visual signature is a field of fine parallel lines. The lines bend, part and flow like combed hair around a parting. Abstract, never literal. No scissors icons, no barber pole clip art, no moustache logos.

Where the line field appears:
- Hero art and section dividers
- Empty states and loading (lines comb into place)
- Booking confirmed moment (lines part, then settle)
- Charts: hatched fills instead of gradient fills
- Avatars without a photo: a unique line pattern per barber

In the real product this is drawn with Skia shaders and paths. In mockups, draw it with inline SVG (many thin paths) or canvas.

## Hard bans (these make work look machine made)
- Gradient washes, glassmorphism, glows, blurred blobs, neon, purple
- Emoji, sparkle icons, "New" badges, pill tags everywhere
- Cards with a colored left border, three identical feature cards in a row with an icon on top
- Centered everything. Generic hero with headline, subhead, two buttons, floating screenshot
- Drop shadows as decoration. Use hairlines and hatching for depth.
- Uppercase tracked micro labels on every block (allowed sparingly, mono font only)
- Stock photo look. No photos at all. Type and line art carry the design.
- Filler copy, lorem ipsum, marketing clichés

## Typography (Google Fonts)
- Display: Bricolage Grotesque. Large sizes, weight 600 to 700, tight tracking (-0.03em), narrow width axis (wdth 75 to 87) where supported. Headlines set big and left aligned.
- Text and UI: Instrument Sans. 400 and 500. 15 to 16px body in app, 17 to 18px on web.
- Numbers, times, prices: Geist Mono. Tabular. Times are a visual feature: set them large.
Scale (app): 11, 13, 15, 17, 22, 28, 40, 64. Line height 1.1 for display, 1.45 for text.

## Shape and layout
- Radius: 4px controls, 14px cards and sheets, full round only for avatars.
- 1px hairlines. 8px spacing grid. Asymmetric layouts with a strong left edge.
- Icons: inline stroke SVG, 1.5px stroke, square caps. Few icons. Words first.
- Touch targets at least 44px. Text contrast at least 4.5:1 (check every theme).

## Themes (white label)
Each salon picks a base theme, then sets its own accent and logo. Four base themes ship. Tokens: ground, surface, raised, ink, muted, line, accent, onAccent.

| Theme | ground | surface | raised | ink | muted | line | accent | onAccent |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Ink (default, dark) | #0E0E0C | #171714 | #1F1F1B | #F2EFE6 | #A09C90 | #2B2A25 | #FF4B1F | #0E0E0C |
| Chalk (light) | #F4F4F1 | #FFFFFF | #EBEBE6 | #111111 | #5E5E58 | #D9D9D2 | #1D3FFF | #FFFFFF |
| Moss (dark green) | #10201A | #162A22 | #1D352B | #EDE8DA | #9DAE9F | #274236 | #D6A94A | #10201A |
| Clay (warm light) | #EFE4DA | #F8F1EA | #E4D5C8 | #2A1A14 | #6E574B | #D3C0B1 | #B5421E | #FFF7F0 |

Adjust a muted or accent value slightly if a contrast check fails. Keep the character.

## Motion (describe in notes, implement on the landing page)
- Springs, not linear easing. 180 to 320ms for UI. Nothing bounces more than once.
- The line field reacts: lines bend toward a press, part around a selected time slot.
- Shared element transition: barber card expands into the booking screen.
- Respect reduced motion: lines hold still, transitions cross fade.
- Performance: one animated canvas per screen, paused off screen, device pixel ratio capped at 2.

## Voice
Plain, confident, short. "Book Idris, 4:30." not "Seamlessly schedule your grooming experience." Buttons say what happens: "Book 4:30 with Idris", "Check in", "Add walk-in".

## Inspiration
Awwwards-level craft: oversized type, strict grid, one signature interaction, restraint. Study the genre, copy no specific site.
