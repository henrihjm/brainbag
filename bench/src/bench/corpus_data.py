"""The committed note catalog: ~150 hand-authored notes across topic families.

This file is the fixture the whole harness scores against. It deliberately
contains the three hard-distractor families the spec calls for:

- **Near-duplicate siblings** — same activity, different year or variant
  ("Sea Kayaking Iceland 2024" vs "Sea Kayaking Iceland 2025"). Detected by
  grouping titles with the year token stripped; `test_corpus_determinism`
  asserts enough of these families exist.
- **Shared-tag families across unrelated topics** — e.g. `planning` spans
  travel, work, home, finance, tools, and people notes.
- **Paraphrase clusters** — the same concept described in different words in
  three different notes; registered in `PARAPHRASE_CLUSTERS` below.

Facts written here are load-bearing: golden questions are authored against
them. Changing a fact or a permalink can break `bench/golden/golden.yaml` —
the schema test catches that.
"""

from .note import Note

NOTES: list[Note] = []

# Paraphrase clusters: members describe one concept with different vocabulary.
# The test asserts every member exists and each cluster has >= 3 notes.
PARAPHRASE_CLUSTERS: dict[str, tuple[str, ...]] = {
    "wild-microbes": (
        "notes/cooking/sourdough-starter-log",
        "notes/cooking/kimchi-lacto-batch-3",
        "notes/cooking/kombucha-second-ferment",
    ),
    "retrieval-practice": (
        "notes/reading/paper-spaced-repetition-scheduler",
        "notes/reading/book-how-to-take-smart-notes",
        "notes/reading/zettelkasten-tag-taxonomy",
    ),
    "sleep-quality": (
        "notes/fitness/sleep-tracking-experiment",
        "notes/fitness/caffeine-cutoff-times",
        "notes/health/eye-screen-breaks",
    ),
}

# ---------------------------------------------------------------- travel (18)
NOTES += [
    Note(
        permalink="notes/travel/iceland-kayaking-2024",
        title="Sea Kayaking Iceland 2024",
        tags=("travel", "kayaking", "iceland"),
        intro="First guided sea-kayak trip along the Snaefellsnes coast; cold water, big swells, unforgettable light.",
        observations=(
            ("trip", "Five-day guided trip on Snaefellsnes with guide Sigrun Halls."),
            (
                "learning",
                "Drysuit gasket tore on day two; salt degrades latex, rinse after every launch.",
            ),
            (
                "fact",
                "Water was 7C even in July; layered merino under the drysuit was right.",
            ),
            (
                "learning",
                "Paddled into Kirkjufell bay at 23:00 in full daylight; the midnight sun changes all the planning.",
            ),
            (
                "expense",
                "Trip cost 1,450 EUR including gear rental; flights were separate.",
            ),
        ),
        relations=(("relates_to", "notes/travel/iceland-kayaking-2025"),),
    ),
    Note(
        permalink="notes/travel/iceland-kayaking-2025",
        title="Sea Kayaking Iceland 2025",
        tags=("travel", "kayaking", "iceland"),
        intro="Return trip; this time the glacier lagoon and a guide who knew every seal haul-out.",
        observations=(
            (
                "trip",
                "Paddled Jokulsarlon glacier lagoon with guide Baldur Ingi on the July 12 slot.",
            ),
            (
                "learning",
                "Book the lagoon slot for early morning; afternoon katabatic wind off the glacier kills the paddle.",
            ),
            (
                "fact",
                "Seals hauled out within ten meters of the kayaks; they are habituated to the tour groups.",
            ),
            (
                "preference",
                "Baldur's company runs smaller pods (max four paddlers) than the 2024 operator.",
            ),
            (
                "learning",
                "Neoprene mitts beat pogies in sleet; hands stayed warm at 6C air temp.",
            ),
        ),
        relations=(("relates_to", "notes/travel/iceland-kayaking-2024"),),
    ),
    Note(
        permalink="notes/travel/lofoten-cabin-2024",
        title="Lofoten Cabin Trip 2024",
        tags=("travel", "norway"),
        intro="Mid-August week in a rorbu cabin at Reine; hike by day, cook by night.",
        observations=(
            (
                "trip",
                "Rented the Reine rorbu (cabin 4) mid-August; faint aurora on the last night.",
            ),
            (
                "fact",
                "Reinebringen stairs (1,971 steps) were closed for maintenance; hopped Ryten instead.",
            ),
            (
                "learning",
                "Cod heads dry on wooden racks everywhere; the smell is part of the place.",
            ),
            (
                "expense",
                "Cabin was 980 EUR for the week; groceries in Leknes cost roughly double Helsinki.",
            ),
        ),
        relations=(("relates_to", "notes/travel/lofoten-cabin-2026"),),
    ),
    Note(
        permalink="notes/travel/lofoten-cabin-2026",
        title="Lofoten Cabin Trip 2026",
        tags=("travel", "norway", "planning"),
        intro="Booked the February 2026 aurora chase; same islands, completely different trip.",
        observations=(
            (
                "trip",
                "Booked the Hamnoy rorbu for Feb 14-21, 2026; booking reference LOF-88213.",
            ),
            (
                "planning",
                "February is the aurora bet: high activity but short snow-safe daylight.",
            ),
            (
                "fact",
                "The Hamnoy cabins sit on stilts over the water; pack microspikes for the gangway ice.",
            ),
            (
                "planning",
                "Flight legs booked: HEL-OSK-BOO-SVJ via Wideroe; the SVJ leg has a 23 kg ski bag limit.",
            ),
        ),
        relations=(("relates_to", "notes/travel/lofoten-cabin-2024"),),
    ),
    Note(
        permalink="notes/travel/tokyo-itinerary-2025",
        title="Tokyo Itinerary 2025",
        tags=("travel", "japan"),
        intro="Ten days in Tokyo with a Sumida-ku base; mostly neighborhoods, one theme park day.",
        observations=(
            (
                "trip",
                "Stayed in a Sumida-ku apartment, seven minutes from the Oshiage station.",
            ),
            (
                "planning",
                "Suica on the phone worked everywhere; Pasmo is identical, do not buy both.",
            ),
            (
                "learning",
                "TeamLab Borderless tickets sell out a month ahead; set a calendar reminder for release day.",
            ),
            (
                "fact",
                "Golden Gai bars seat six people; the cover charge (500-1,000 yen) is normal, not a scam.",
            ),
        ),
    ),
    Note(
        permalink="notes/travel/kyoto-temple-notes",
        title="Kyoto Temple Notes",
        tags=("travel", "japan"),
        intro="Which temples are worth the crowds and which are worth the early alarm.",
        observations=(
            (
                "learning",
                "Fushimi Inari at 06:00 is a different place: quiet path, deer, no tour buses.",
            ),
            (
                "fact",
                "Most temples close by 17:00; the illuminations in November run late but need tickets.",
            ),
            (
                "preference",
                "Philosopher's Path early morning beats sunset; the light is softer and the benches are free.",
            ),
            (
                "learning",
                "Kinkaku-ji is worth one visit and never a second; Ginkaku-ji garden rewards slow walking.",
            ),
        ),
        relations=(("relates_to", "notes/travel/tokyo-itinerary-2025"),),
    ),
    Note(
        permalink="notes/travel/osaka-food-tour",
        title="Osaka Food Tour",
        tags=("travel", "japan", "food"),
        intro="Two days of eating through Kuromon market and the arcades.",
        observations=(
            (
                "trip",
                "Kuromon Ichiba market at 09:00: scallops grilled in shell, 600 yen a pair.",
            ),
            (
                "fact",
                "The best takoyaki stand is the one facing Denden Town's north exit, octopus on display.",
            ),
            (
                "learning",
                "Osaka portions run double Tokyo's; order one dish at a time.",
            ),
        ),
        relations=(("relates_to", "notes/travel/tokyo-itinerary-2025"),),
    ),
    Note(
        permalink="notes/travel/lisbon-food-walks",
        title="Lisbon Food Walks",
        tags=("travel", "portugal", "food"),
        intro="Where to eat in Lisbon without a queue, learned over three visits.",
        observations=(
            (
                "fact",
                "Manteigaria's pastel de nata queue moves fast; the bell rings when a tray comes out.",
            ),
            (
                "preference",
                "Time Out Market is for research, tasca counters in Alfama are for lunch.",
            ),
            (
                "learning",
                "Bica and bica duplo: the duplo is what a foreigner calls a double espresso.",
            ),
        ),
        relations=(("relates_to", "notes/people/elena-rossi"),),
    ),
    Note(
        permalink="notes/travel/douro-valley-quintas",
        title="Douro Valley Quinta Visits",
        tags=("travel", "portugal", "wine"),
        intro="Day trip upriver from Pinhao; which quintas pour honestly and which pour for buses.",
        observations=(
            (
                "fact",
                "Quinta tasting fees run about 15 EUR for five pours; the fee is waived above a bottle purchase.",
            ),
            (
                "learning",
                "Pinhao station tiles map the whole valley; take the photo before the train, not after.",
            ),
            (
                "preference",
                "The small quintas upstream of Pinhao pour slowly and honestly; the river-front ones herd buses.",
            ),
        ),
        relations=(("relates_to", "notes/travel/lisbon-food-walks"),),
    ),
    Note(
        permalink="notes/travel/marrakech-riad-notes",
        title="Marrakech Riad Notes",
        tags=("travel", "morocco"),
        intro="Staying inside the medina; heat, rooftops, and haggling notes.",
        observations=(
            (
                "fact",
                "Riad Dar Yasmine: rooftop breakfast included, hammam slot bookable on arrival.",
            ),
            (
                "learning",
                "Open haggling at about 40 percent of the first price; walking away slowly is the real tool.",
            ),
            (
                "learning",
                "The medina is a maze, but every dead end runs along a wall; follow walls, not lines of sight.",
            ),
        ),
    ),
    Note(
        permalink="notes/travel/inca-trail-permits",
        title="Inca Trail Permits",
        tags=("travel", "peru", "hiking", "planning"),
        intro="The permit game for the classic four-day Inca Trail, written down so the next booking is calm.",
        observations=(
            (
                "fact",
                "May dry-season permits sell out by January; book the release day in November.",
            ),
            (
                "fact",
                "Permits are name-bound and passport-checked at the second checkpoint; passport number must match exactly.",
            ),
            (
                "planning",
                "Porter fees are fixed by regulation; tipping at the Stone Barracks gate is the custom, not the rule.",
            ),
            (
                "learning",
                "Altitude hits on day two at Dead Woman's Pass (4,215 m); spent two days in Cusco first and still felt it.",
            ),
        ),
    ),
    Note(
        permalink="notes/travel/vietnam-street-food",
        title="Hanoi Street Food",
        tags=("travel", "vietnam", "food"),
        intro="A week of eating on plastic stools; the stands worth a detour.",
        observations=(
            (
                "fact",
                "The bun cha place on Nguyen Thai Hoc street grills pork over coals all morning; go before noon.",
            ),
            (
                "learning",
                "Egg coffee at Cafe Giang is the original; everything else is a copy with softer foam.",
            ),
            (
                "preference",
                "Pho bo breakfast beats pho dinner; the bones have all morning.",
            ),
        ),
    ),
    Note(
        permalink="notes/travel/switzerland-train-passes",
        title="Swiss Train Passes Compared",
        tags=("travel", "switzerland", "planning"),
        intro="Half Fare Card versus Swiss Travel Pass, worked out on a real itinerary.",
        observations=(
            (
                "fact",
                "Break-even between Half Fare Card and Swiss Travel Pass lands at roughly 240 CHF of full fares in a week.",
            ),
            (
                "planning",
                "For the Berner Oberland loop, the Half Fare Card won by 90 CHF; mountain railways only get 25-50 percent either way.",
            ),
            (
                "learning",
                "The Jungfraujoch ticket is expensive even discounted; the Murren route is half the price and twice the view.",
            ),
        ),
    ),
    Note(
        permalink="notes/travel/nz-campervan-route",
        title="New Zealand Campervan Route",
        tags=("travel", "new-zealand"),
        intro="Six weeks both islands, self-contained campervan, freedom camping rules learned the hard way.",
        observations=(
            (
                "fact",
                "Freedom camping requires a certified self-contained vehicle; the blue sticker is checked.",
            ),
            (
                "learning",
                "New Zealand drives on the left; the rental taught right-hand gear changes in one afternoon.",
            ),
            (
                "planning",
                "Book the Milford Sound cruise before the camper; the camper is flexible, the cruise is not.",
            ),
            (
                "fact",
                "Sandflies on the west coast are the real hazard; repellent with DEET works, bracelets do not.",
            ),
        ),
    ),
    Note(
        permalink="notes/travel/oaxaca-cooking-class",
        title="Oaxaca Cooking Class",
        tags=("travel", "mexico", "food"),
        intro="Mole negro from scratch with Chef Ana; the market hour before the class is the real lesson.",
        observations=(
            (
                "trip",
                "Mole negro class with Chef Ana Ramirez; twenty-eight ingredients, chiles stemmed by feel.",
            ),
            (
                "fact",
                "The class starts in Mercado 20 de Noviembre at 08:30; the smoked chile stall is passaje ground floor.",
            ),
            (
                "learning",
                "Toasting chiles dark makes mole bitter; the correct color is mahogany, and Ana counts seconds out loud.",
            ),
        ),
        relations=(("relates_to", "notes/cooking/massaman-curry-paste"),),
    ),
    Note(
        permalink="notes/travel/iceland-packing-list",
        title="Iceland Packing List",
        tags=("travel", "iceland", "kayaking", "planning"),
        intro="What actually got used on two Iceland trips, distilled into a list.",
        observations=(
            (
                "fact",
                "A 20 L drybag replaces a daypack on the water; straps double as carry handles.",
            ),
            (
                "learning",
                "Gaiters beat waterproof boots for the black-sand hikes; boots stay dry, feet stay the same.",
            ),
            (
                "planning",
                "Packing cubes by activity (paddle, hike, town) made the campervan livable.",
            ),
        ),
        relations=(("relates_to", "notes/travel/iceland-kayaking-2025"),),
    ),
    Note(
        permalink="notes/travel/travel-rewards-strategy",
        title="Travel Rewards Strategy",
        tags=("travel", "finance", "planning"),
        intro="How I route spending through transferable points without ever carrying a balance.",
        observations=(
            (
                "decision",
                "Chose transferable points over cashback in 2023; peak-season business fares redeemed 4x the cashback value.",
            ),
            (
                "fact",
                "Transfer to partners during promotions; the March and October transfer bonuses cover most of my redemptions.",
            ),
            (
                "rule",
                "Never carry a balance; the 22 percent APR erases every mile earned.",
            ),
            (
                "planning",
                "Redeem business-class fares for long haul, cash for short hops; economy redemptions waste the multiplier.",
            ),
        ),
        relations=(("relates_to", "notes/finance/credit-card-rewards"),),
    ),
    Note(
        permalink="notes/travel/vaccination-entry-tracker",
        title="Vaccination and Entry Rules Tracker",
        tags=("travel", "planning"),
        intro="Per-country entry and vaccine requirements checked before each booking.",
        observations=(
            (
                "fact",
                "Yellow fever certificate is recommended (not required) for the Peru Amazon; the Andes leg needs nothing.",
            ),
            (
                "planning",
                "Check rules at booking, again 30 days out, and 7 days out; they changed twice in 2025 alone.",
            ),
            (
                "learning",
                "Scan every document and email it to myself; the paper card stayed in the hotel safe.",
            ),
        ),
    ),
]

# --------------------------------------------------------------- cooking (16)
NOTES += [
    Note(
        permalink="notes/cooking/sourdough-starter-log",
        title="Sourdough Starter Log",
        note_type="note",
        tags=("cooking", "baking"),
        intro="Feeding log for Gertrude, the rye starter; what keeps the culture lively.",
        observations=(
            (
                "fact",
                "Feeding ratio 1:1:1 (starter:flour:water) doubles the volume in about four hours at 26C.",
            ),
            (
                "learning",
                "The wild yeast and lactic acid bacteria in the starter are what leaven and flavor the loaf; a sluggish culture smells like acetone and needs extra feedings.",
            ),
            (
                "learning",
                "Whole rye flour ferments faster than white; on baking day the starter peaks in three hours.",
            ),
            (
                "fact",
                "A spotless jar with a loose lid prevents the gray liquid (hooch) from returning.",
            ),
        ),
        relations=(("relates_to", "notes/cooking/sourdough-country-loaf"),),
    ),
    Note(
        permalink="notes/cooking/sourdough-country-loaf",
        title="Sourdough Country Loaf",
        tags=("cooking", "baking"),
        intro="The base recipe everything else is compared against.",
        observations=(
            (
                "recipe",
                "78 percent hydration, 20 percent levain, 2 percent salt; bulk at 26C for five hours.",
            ),
            (
                "learning",
                "Cold-retarding the shaped loaf overnight in the fridge deepens flavor and makes scoring clean.",
            ),
            (
                "fact",
                "Dutch oven preheated at 250C for 45 minutes gives the oven spring; steam comes from the loaf itself.",
            ),
            (
                "metric",
                "Best crumb so far on the 22-minute open-lid bake; any longer and the crust thickens.",
            ),
        ),
        relations=(
            ("relates_to", "notes/cooking/sourdough-rye-loaf"),
            ("relates_to", "notes/cooking/sourdough-starter-log"),
        ),
    ),
    Note(
        permalink="notes/cooking/sourdough-rye-loaf",
        title="Sourdough Rye Loaf",
        tags=("cooking", "baking"),
        intro="The dense Scandinavian-style loaf; half the flour is rye and the whole schedule changes.",
        observations=(
            (
                "recipe",
                "50 percent rye flour, 85 percent hydration; the dough barely holds shape and that is correct.",
            ),
            (
                "learning",
                "Rye doughs need less kneading and more time; overworked rye bakes gummy.",
            ),
            (
                "fact",
                "Bake an extra ten minutes covered compared to the country loaf; rye holds water longer.",
            ),
            (
                "preference",
                "Caraway seeds divided between two schools in this house; the loaf tolerates both.",
            ),
        ),
        relations=(("relates_to", "notes/cooking/sourdough-country-loaf"),),
    ),
    Note(
        permalink="notes/cooking/ramen-tonkotsu-broth",
        title="Tonkotsu Ramen Broth",
        tags=("cooking", "ramen"),
        intro="The weekend project broth; opaque, gelatinous, worth every hour.",
        observations=(
            (
                "recipe",
                "Rolling boil for twelve hours; blanch the bones first or the broth turns gray and muddy.",
            ),
            (
                "fact",
                "Pork femur and trotters at 2:1 give the gelatin body; chicken feet push it further if the butcher has them.",
            ),
            (
                "learning",
                "The cloudiness is emulsified fat, not scum; keep the boil hard and top up with hot water only.",
            ),
            (
                "metric",
                "Yield: four bowls per 5 kg of bones; the broth sets solid when chilled, which is the pass/fail test.",
            ),
        ),
        relations=(("relates_to", "notes/cooking/ramen-shoyu-weeknight"),),
    ),
    Note(
        permalink="notes/cooking/ramen-shoyu-weeknight",
        title="Weeknight Shoyu Ramen",
        tags=("cooking", "ramen"),
        intro="The 20-minute version for after work; a doctored dashi does the heavy lifting.",
        observations=(
            (
                "recipe",
                "Twenty minutes flat: kombu-shiitake dashi base, tare of soy and mirin, and a soft egg started first.",
            ),
            (
                "fact",
                "Store dashi sachets plus a dried shiitake get 80 percent of the flavor for 10 percent of the effort.",
            ),
            (
                "learning",
                "Undercook the noodles by a minute; the hot tare broth finishes them in the bowl.",
            ),
        ),
        relations=(("relates_to", "notes/cooking/ramen-tonkotsu-broth"),),
    ),
    Note(
        permalink="notes/cooking/coffee-v60-recipe",
        title="V60 Pour-Over Recipe",
        tags=("cooking", "coffee"),
        intro="The repeatable morning brew; small changes, logged results.",
        observations=(
            (
                "recipe",
                "15 g coffee to 250 ml water at 94C, three equal pours, 2:45 total drawdown.",
            ),
            (
                "learning",
                "A coarser grind fixes a bitter cup faster than a temperature drop; change one variable at a time.",
            ),
            (
                "fact",
                "Rinse the paper until it stops smelling papery; that single step fixed the cardboard taste.",
            ),
        ),
        relations=(("relates_to", "notes/cooking/coffee-espresso-dialing"),),
    ),
    Note(
        permalink="notes/cooking/coffee-espresso-dialing",
        title="Espresso Dialing Notes",
        tags=("cooking", "coffee"),
        intro="How to pull a balanced shot on the little machine, logged as a recipe.",
        observations=(
            (
                "recipe",
                "18 g in, 36 g out, 27 seconds; grind finer until the shot runs slow, then back off one step.",
            ),
            (
                "fact",
                "Sour and fast means too coarse; bitter and slow means too fine; the middle is a wide target.",
            ),
            (
                "learning",
                "Purging the grinder after changing beans saves two wasted shots every time.",
            ),
        ),
        relations=(("relates_to", "notes/cooking/coffee-v60-recipe"),),
    ),
    Note(
        permalink="notes/cooking/kimchi-lacto-batch-3",
        title="Kimchi Lacto-Ferment, Batch 3",
        tags=("cooking", "fermentation"),
        intro="Third batch of Napa cabbage kimchi; the salinity finally dialed.",
        observations=(
            (
                "recipe",
                "2.2 percent salt by weight of the vegetable; five days at 18C, then the fridge.",
            ),
            (
                "learning",
                "The salt draws brine out of the cabbage and the lactobacilli in that brine do the fermenting; no starter needed.",
            ),
            (
                "fact",
                "Batch 3 (2.2 percent) beat batch 2 (3 percent), which was over-salted and slow to sour.",
            ),
            (
                "learning",
                "Daikon goes in the last hour of salting or it stays rigid for weeks.",
            ),
        ),
        relations=(("relates_to", "notes/cooking/sourdough-starter-log"),),
    ),
    Note(
        permalink="notes/cooking/kombucha-second-ferment",
        title="Kombucha Second Ferment",
        tags=("cooking", "fermentation"),
        intro="Carbonation notes for the second ferment; what the SCOBY left behind.",
        observations=(
            (
                "recipe",
                "Seven days first ferment, then three days second ferment in bottles with a thumb of ginger.",
            ),
            (
                "learning",
                "The culture (SCOBY) metabolizes sugar into acetic acid and carbon dioxide; bottling while sweet is what builds fizz.",
            ),
            (
                "fact",
                "Bottles need headroom of one finger and a daily burp after day two; the ginger batch pressurized fastest.",
            ),
        ),
        relations=(("relates_to", "notes/cooking/kimchi-lacto-batch-3"),),
    ),
    Note(
        permalink="notes/cooking/paella-valencia",
        title="Paella Valenciana Notes",
        tags=("cooking", "spanish"),
        intro="The honest version: rabbit, chicken, beans, and a fight about chorizo.",
        observations=(
            (
                "recipe",
                "Socarrat comes from raising the heat only at the end, until the rice crackles from below.",
            ),
            (
                "fact",
                "Authentic Valencian paella has no chorizo and no onions; the debate is settled at the source.",
            ),
            (
                "learning",
                "Bomba rice absorbs triple its volume and forgives timing; calasparra is the fallback.",
            ),
            (
                "learning",
                "A paella pan wider than the burner heats in rings; rotate the pan, never stir the rice.",
            ),
        ),
    ),
    Note(
        permalink="notes/cooking/massaman-curry-paste",
        title="Massaman Curry Paste from Scratch",
        tags=("cooking", "thai"),
        intro="Roasted-spice paste that beats any jar; the drying step matters.",
        observations=(
            (
                "recipe",
                "Toast dried guajillo and cascabel chilies whole, then blend with lemongrass, galangal, and toasted spices.",
            ),
            (
                "learning",
                "Toasting the dried chilies wakes the oils; paste from raw chilies tastes flat no matter what follows.",
            ),
            (
                "fact",
                "Massaman leans warm (cinnamon, cardamom, clove) unlike green curry's bright herbs; that is the spice-trader history in a bowl.",
            ),
        ),
        relations=(("relates_to", "notes/travel/oaxaca-cooking-class"),),
    ),
    Note(
        permalink="notes/cooking/cast-iron-seasoning",
        title="Cast Iron Seasoning Routine",
        tags=("cooking", "maintenance"),
        intro="Why the pan is slick and what breaks it; the maintenance loop in one page.",
        observations=(
            (
                "recipe",
                "Thin flaxseed oil wipe, upside down at 250C for one hour; repeat three times for bare metal.",
            ),
            (
                "learning",
                "Seasoning is polymerized oil, not grease; every hot pan with fat added renews it a little.",
            ),
            (
                "rule",
                "No soap scouring pad ever; chainmail and hot water, then two minutes on the burner to dry.",
            ),
        ),
    ),
    Note(
        permalink="notes/cooking/knife-sharpening-whetstone",
        title="Whetstone Knife Sharpening",
        tags=("cooking", "tools"),
        intro="The 1000/6000 stone routine that made the knives scary again.",
        observations=(
            (
                "recipe",
                "1000 grit to raise a burr, 6000 to polish; fifteen degrees is the angle, thumb on the spine as the gauge.",
            ),
            (
                "learning",
                "Sharpness is a burr you raise and remove; feeling for the wire edge on both sides is the whole skill.",
            ),
            (
                "fact",
                "Two minutes per side monthly beats an hour-long rescue session quarterly.",
            ),
        ),
        relations=(("relates_to", "notes/cooking/cast-iron-seasoning"),),
    ),
    Note(
        permalink="notes/cooking/tomato-sauce-marcella",
        title="Marcella-Style Tomato Sauce",
        tags=("cooking", "italian"),
        intro="Three ingredients, forty-five minutes, no pan to wash afterwards.",
        observations=(
            (
                "recipe",
                "Canned tomatoes, halved onion, 60 g butter; simmer uncovered 45 minutes, fish out the onion.",
            ),
            (
                "learning",
                "The butter carries the tomato's edge; olive oil additions make it taste like a different sauce.",
            ),
            (
                "preference",
                "San Marzano cans only; the cheap store brand stays sharp even after the long simmer.",
            ),
        ),
    ),
    Note(
        permalink="notes/cooking/hosting-dinner-eight",
        title="Hosting Dinner for Eight",
        tags=("cooking", "planning"),
        intro="The run-of-show for a sit-down dinner that does not leave the cook stranded.",
        observations=(
            (
                "planning",
                "Coq au vin the day before; starch is the only stovetop job on the night.",
            ),
            (
                "fact",
                "Six at the table fits the dining room; eight needs the leaf extension and the wide chairs moved.",
            ),
            (
                "planning",
                "Wine opened an hour early; the cheap-but-good pick is 12 EUR a bottle, times three.",
            ),
            (
                "learning",
                "Write the serving order on a sticky note on the counter; mid-party memory is unreliable.",
            ),
        ),
    ),
    Note(
        permalink="notes/cooking/freezer-inventory-system",
        title="Freezer Inventory System",
        tags=("cooking", "planning"),
        intro="The ledger that ended the mystery-meal era.",
        observations=(
            (
                "planning",
                "Magnetic whiteboard lists contents by row; the rule is you write down what goes in before the door closes.",
            ),
            (
                "fact",
                "Every item is labeled with contents and eat-by date; anything unlabeled older than a month is compost.",
            ),
            (
                "learning",
                "Flat-packed bags freeze faster and thaw faster; the book-shelf arrangement beat the bin system.",
            ),
        ),
    ),
]

# ------------------------------------------------------------------ work (18)
NOTES += [
    Note(
        permalink="notes/work/orchid-billing-migration-plan",
        title="Orchid Billing Migration Plan",
        note_type="project",
        tags=("work", "planning"),
        intro="Moving invoicing off the legacy monolith to the new billing service, in four phases.",
        observations=(
            (
                "decision",
                "Double-write for six weeks behind the billing_v2 feature flag before any read cutover.",
            ),
            (
                "planning",
                "Phase order: shadow-write, verify parity, flip reads for trial accounts, then flip paid accounts one cohort per day.",
            ),
            (
                "fact",
                "Parity check runs hourly; mismatch over 0.01 percent of invoices pages the migration channel.",
            ),
            (
                "risk",
                "Legacy emits VAT rounded half-up; new service rounds half-even — the parity checker must know or phase three fails loudly.",
            ),
        ),
        relations=(("relates_to", "notes/work/orchid-billing-postmortem"),),
    ),
    Note(
        permalink="notes/work/orchid-billing-postmortem",
        title="Orchid Billing Postmortem",
        tags=("work", "postmortem"),
        intro="What the 47-minute billing outage taught, written while it was fresh.",
        observations=(
            (
                "fact",
                "Customer-visible outage lasted 47 minutes; 312 invoices were double-charged and later reversed.",
            ),
            (
                "learning",
                "Root cause: idempotency key collisions when retries reused the request UUID across the flag boundary.",
            ),
            (
                "action",
                "Idempotency keys now embed the schema version; regression test added at the migration seam.",
            ),
            (
                "learning",
                "The runbook had the right steps but the wrong order; page first, verify second.",
            ),
        ),
        relations=(("relates_to", "notes/work/orchid-billing-migration-plan"),),
    ),
    Note(
        permalink="notes/work/redwood-launch-retro-2024",
        title="Redwood Retrospective 2024",
        tags=("work", "retro"),
        intro="Launch-year retrospective for the Redwood search platform; what shipped and what slipped.",
        observations=(
            (
                "fact",
                "Launched June 2024, two months late; the delay was the index rebuild, not the API.",
            ),
            (
                "learning",
                "Index rebuild took nine hours until the compaction fix brought it to 45 minutes.",
            ),
            (
                "decision",
                "Held the launch until the on-call runbook had survived one game day; it paid for itself in week three.",
            ),
            (
                "metric",
                "Launch-quarter adoption: 61 percent of teams migrated by October.",
            ),
        ),
        relations=(("relates_to", "notes/work/redwood-scale-retro-2025"),),
    ),
    Note(
        permalink="notes/work/redwood-scale-retro-2025",
        title="Redwood Retrospective 2025",
        tags=("work", "retro"),
        intro="Scale-year retrospective; the system works, now it has to work big.",
        observations=(
            (
                "fact",
                "p99 search latency reached 1.2 seconds after the shard rebalance; the quarterly goal was under 1.5 seconds.",
            ),
            (
                "learning",
                "Hot-shard storms come from tenants with bursty indexing; jittered backoff beats fixed retries.",
            ),
            (
                "decision",
                "Invested in capacity modeling over another cache tier; the cache was masking the imbalance.",
            ),
            (
                "metric",
                "Uptime 99.97 percent for the year; both SEV2s traced to the same noisy-neighbor pattern.",
            ),
        ),
        relations=(("relates_to", "notes/work/redwood-launch-retro-2024"),),
    ),
    Note(
        permalink="notes/work/redwood-search-infra-decision",
        title="Redwood Search Infra Decision",
        note_type="decision",
        tags=("work", "research"),
        intro="Why Redwood retrieval is two-stage, and what we gave up.",
        observations=(
            (
                "decision",
                "Two-stage retrieval: BM25 for recall, a cross-encoder to rerank the top 100 candidates.",
            ),
            (
                "fact",
                "Pure vector recall missed exact identifiers; pure BM25 missed paraphrases, so the hybrid covers both failure modes.",
            ),
            (
                "learning",
                "The cross-encoder costs 30 ms per candidate batch; capping candidates at 100 keeps p99 inside budget.",
            ),
            (
                "question",
                "Do we need a rank-fusion layer at all when the reranker sees both lists? — parked until the eval harness exists.",
            ),
        ),
        relations=(
            ("relates_to", "notes/work/redwood-scale-retro-2025"),
            ("relates_to", "notes/reading/book-ddia"),
        ),
    ),
    Note(
        permalink="notes/work/juniper-mobile-offline",
        title="Juniper Mobile Offline Sync",
        note_type="project",
        tags=("work", "mobile"),
        intro="The offline-first sync layer for the field app; conflicts, queues, and what merges last.",
        observations=(
            (
                "decision",
                "CRDT per field, not per record; two reps editing different fields should never conflict.",
            ),
            (
                "fact",
                "Offline queue depth peaked at 41 ops per device in the pilot; flush takes under two seconds on reconnect.",
            ),
            (
                "learning",
                "Clock skew on cheap Android tablets is real; use the server clock for every ordering decision.",
            ),
        ),
    ),
    Note(
        permalink="notes/work/cedar-auth-migration",
        title="Cedar Auth Migration",
        note_type="project",
        tags=("work", "security"),
        intro="Swapping the hand-rolled sessions for the managed auth provider without logging anyone out.",
        observations=(
            (
                "decision",
                "Session rotation on every privilege change; the old system never rotated and it showed in the audit.",
            ),
            (
                "fact",
                "Migration ran with zero forced logouts by accepting both tokens for two weeks.",
            ),
            (
                "learning",
                "The legacy password hash was unsalted MD5 — the migration's silent win is that it no longer exists.",
            ),
        ),
    ),
    Note(
        permalink="notes/work/interview-loop-questions",
        title="Interview Loop Question Bank",
        tags=("work", "hiring"),
        intro="Questions that survived a year of interviewing, with what each one signals.",
        observations=(
            (
                "fact",
                "The rate-limiter design question separates memorized answers from actual reasoning; ask for the failure mode, not the diagram.",
            ),
            (
                "learning",
                "Candidates who ask about the data model before drawing boxes tend to do the same on the job.",
            ),
            (
                "rule",
                "Never ask anything whose answer you could not evaluate in five minutes of reading code.",
            ),
        ),
    ),
    Note(
        permalink="notes/work/perf-review-promo-case",
        title="Promo Case Draft",
        tags=("work", "career"),
        intro="Drafting the staff-engineer case; scope, not heroics.",
        observations=(
            (
                "fact",
                "The bar: sustained scope across teams for two cycles; one heroic quarter reads as luck to the committee.",
            ),
            (
                "learning",
                "Write the impact narrative in the artifact order the committee reads: what changed for users, then for teams, then for me.",
            ),
            (
                "todo",
                "Collect the two design docs that show cross-team review leadership before the next calibration.",
            ),
        ),
    ),
    Note(
        permalink="notes/work/onboarding-buddy-notes",
        title="Onboarding Buddy Notes",
        tags=("work", "mentoring"),
        intro="What new joiners actually get stuck on, gathered over three buddy rounds.",
        observations=(
            (
                "fact",
                "First-week blockers are environment (twice), permissions (once per cohort), and nobody knows why the staging seed is stale.",
            ),
            (
                "learning",
                "New joiners who write their first PR in week one stick around; get the smallest safe diff ready in advance.",
            ),
            (
                "todo",
                "Turn the buddy checklist into a repo file so it stops living in DMs.",
            ),
        ),
    ),
    Note(
        permalink="notes/work/standup-notes-march",
        title="Standup Notes, March",
        tags=("work", "meeting"),
        intro="Asynchronous standup thread, March; the month the deploy freeze finally lifted.",
        observations=(
            (
                "fact",
                "March standups averaged 4 minutes of sync time after the async switch; the meeting itself is now 15, twice a week.",
            ),
            (
                "todo",
                "Apr: retire the Wednesday sync if the written thread keeps its readership.",
            ),
            (
                "learning",
                "Written standups surfaced one blocker that voice standups had buried for two weeks.",
            ),
        ),
    ),
    Note(
        permalink="notes/work/vendor-datatalks-contract",
        title="DataTalks Vendor Contract",
        tags=("work", "vendor"),
        intro="Contract notes for the DataTalks analytics add-on renewal.",
        observations=(
            (
                "fact",
                "Contract carries a 99.9 percent uptime SLA with service credits that require the monthly report as evidence.",
            ),
            (
                "learning",
                "The termination clause needs 90 days' notice in writing; the renewal auto-renews 60 days out.",
            ),
            (
                "expense",
                "Renewal quoted at 18,400 EUR/year, up 9 percent; the cap discussion saved the increase.",
            ),
        ),
    ),
    Note(
        permalink="notes/work/meeting-cadence-experiment",
        title="Meeting Cadence Experiment",
        tags=("work", "planning"),
        intro="Six weeks with fewer standing meetings; the results, unromantic and useful.",
        observations=(
            (
                "decision",
                "Cut standing syncs from five to three and made the other two written; the weekly demo survived untouched.",
            ),
            (
                "fact",
                "After six weeks: cycle time unchanged, meeting load down 3.5 hours per week, one skipped decision surfaced late.",
            ),
            (
                "learning",
                "Written updates work when they have a deadline; a thread without a due date is a diary.",
            ),
        ),
    ),
    Note(
        permalink="notes/work/incident-sev-taxonomy",
        title="Severity Taxonomy",
        tags=("work", "incident"),
        intro="SEV1-SEV3 with concrete examples, so paging decisions stop being vibes.",
        observations=(
            (
                "fact",
                "SEV1: customer data loss risk or full outage — page now, incident channel required. SEV2: degraded, workaround exists. SEV3: cosmetic or single-tenant.",
            ),
            (
                "rule",
                "Severity is set by impact, not by how loud the report is; downgrades happen after the workaround lands.",
            ),
            (
                "learning",
                "Every SEV1 retro at this company has found a missing runbook step; the taxonomy is the cheap half of the fix.",
            ),
        ),
    ),
    Note(
        permalink="notes/work/laptop-setup",
        title="Work Laptop Setup",
        tags=("work", "tools"),
        intro="The rebuild checklist, so the next laptop takes an afternoon, not a week.",
        observations=(
            (
                "fact",
                "Dock drives two 4K monitors at 60 Hz; the second monitor needs the DP port, HDMI caps at 30 Hz.",
            ),
            (
                "todo",
                "Keep the dotfiles clone first, package manager second, everything else third.",
            ),
            (
                "learning",
                "Time Machine excludes node_modules for a reason; restore times dropped from hours to minutes.",
            ),
        ),
        relations=(("relates_to", "notes/tools/dotfiles-bootstrap"),),
    ),
    Note(
        permalink="notes/work/remote-ergonomics",
        title="Home Office Ergonomics",
        tags=("work", "health", "someday"),
        intro="What the physio said about the desk, and what I changed.",
        observations=(
            (
                "fact",
                "Monitor top at eyebrow height, elbows at 90 degrees; the laptop stand plus external keyboard is non-negotiable.",
            ),
            (
                "learning",
                "Standing all day trades back pain for calf fatigue; alternate every 45 minutes.",
            ),
            (
                "someday",
                "Test a split keyboard before buying; wrist angle is the current suspect.",
            ),
        ),
    ),
    Note(
        permalink="notes/work/conference-talk-submission",
        title="Conference Talk Submission",
        tags=("work", "planning"),
        intro="CfP draft for the recall-evaluation talk; deadlines and the one-paragraph pitch.",
        observations=(
            (
                "planning",
                "CfP closes November 1; draft the outline two weekends before, slides only after acceptance.",
            ),
            (
                "fact",
                "The pitch: every search change is a recall change, and a 100-question golden set is the cheapest insurance.",
            ),
            (
                "learning",
                "Talks with one concrete number in the abstract get accepted more than talk titles with puns; submission data from two years.",
            ),
        ),
    ),
    Note(
        permalink="notes/work/side-project-principles",
        title="Side Project Principles",
        tags=("work", "principles"),
        intro="Rules from finishing (and abandoning) enough side projects.",
        observations=(
            (
                "principle",
                "Ship in four weekends or cut scope; the sixth weekend is where projects die.",
            ),
            ("principle", "One user who returns beats ten who star it."),
            (
                "learning",
                "Every abandoned project died in the boring middle; schedule the boring middle as tasks, not vibes.",
            ),
        ),
    ),
]

# --------------------------------------------------------------- fitness (12)
NOTES += [
    Note(
        permalink="notes/fitness/half-marathon-training-2024",
        title="Half Marathon Training 2024",
        tags=("fitness", "running"),
        intro="Base-building year; the plan that worked and the finish line photo that exists.",
        observations=(
            (
                "metric",
                "Race result 1:52:37; negative split accidental but instructive.",
            ),
            (
                "fact",
                "Weeks 8-12 of the plan carried the most fitness; the earlier weeks were just habit repair.",
            ),
            (
                "learning",
                "Long-run pace a minute slower than target made the interval sessions possible.",
            ),
            (
                "learning",
                "Hip strength work (clamshells, daily) is what made the knee quiet down.",
            ),
        ),
        relations=(("relates_to", "notes/fitness/half-marathon-training-2025"),),
    ),
    Note(
        permalink="notes/fitness/half-marathon-training-2025",
        title="Half Marathon Training 2025",
        tags=("fitness", "running"),
        intro="The sub-1:50 attempt; what changed, what broke, what finished.",
        observations=(
            (
                "metric",
                "Race result 1:49:58 — goal met by two seconds, do not make a habit of that margin.",
            ),
            (
                "planning",
                "Goal sub-1:50 set in January; training paces derived from a 46:10 10K in March.",
            ),
            (
                "fact",
                "Two tempo sessions weekly was the difference from last year's plan; easy mileage stayed the same.",
            ),
            (
                "learning",
                "Drank at every station in the last 5K; the hydration lesson from 2024 stuck.",
            ),
        ),
        relations=(("relates_to", "notes/fitness/half-marathon-training-2024"),),
    ),
    Note(
        permalink="notes/fitness/strength-5x5",
        title="5x5 Strength Program",
        tags=("fitness", "strength"),
        intro="Barbell basics three days a week; the numbers that moved.",
        observations=(
            (
                "metric",
                "Squat 5RM reached 100 kg in month four; bench stuck at 72.5 kg for six weeks, then moved.",
            ),
            (
                "learning",
                "Deload weeks are not optional; the plateau broke the week after the first proper deload.",
            ),
            (
                "fact",
                "Warm-up sets of five at 40/60/80 percent take eight minutes and prevent the second-day stiffness.",
            ),
        ),
    ),
    Note(
        permalink="notes/fitness/climbing-outdoor-transition",
        title="Climbing: Gym to Outdoor Transition",
        tags=("fitness", "climbing"),
        intro="From plastic to granite; skills the gym never taught.",
        observations=(
            (
                "fact",
                "First outdoor lead: 6a slab at Olhava; the grade felt harder and easier at the same time.",
            ),
            (
                "learning",
                "Reading granite smears is a separate skill from gym holds; trust friction, not textures.",
            ),
            (
                "fact",
                "Belay check ritual (partner + harness + knot) out loud every climb, no exceptions.",
            ),
            (
                "learning",
                "Falls on slabs are longer than they look; clip before the feet go high.",
            ),
        ),
    ),
    Note(
        permalink="notes/fitness/yoga-hip-mobility",
        title="Yoga for Hip Mobility",
        tags=("fitness", "mobility"),
        intro="Twenty minutes that un-desk the hips; what stays in the rotation.",
        observations=(
            (
                "fact",
                "The 90/90 hip switch is the one position that exposed how tight the external rotators were.",
            ),
            (
                "learning",
                "Consistency beats depth; ten minutes daily beat an hour of Sunday heroics.",
            ),
            (
                "preference",
                "Follow-along videos with no talking work best; the counting is enough.",
            ),
        ),
        relations=(("relates_to", "notes/fitness/half-marathon-training-2024"),),
    ),
    Note(
        permalink="notes/fitness/swimming-open-water",
        title="Open Water Swimming",
        tags=("fitness", "swimming"),
        intro="From lane ropes to lake buoys; the first season's notes.",
        observations=(
            (
                "fact",
                "First 1.5 km without a wetsuit exit in mid-July at the lake; water 19C, fine.",
            ),
            (
                "learning",
                "Sighting every six strokes costs almost no speed; every twenty costs the straight line.",
            ),
            (
                "fact",
                "Wetsuit for anything under 16C; the cold-shock gasp passes but the coordination does not return.",
            ),
        ),
    ),
    Note(
        permalink="notes/fitness/rowing-erg-thresholds",
        title="Rowing Erg Thresholds",
        tags=("fitness", "rowing"),
        intro="Winter cross-training numbers; what the splits say about fitness.",
        observations=(
            (
                "metric",
                "2K test at 2:05 split (7:49 total) is the current threshold marker.",
            ),
            (
                "fact",
                "Stroke rate above 28 on long pieces is borrowing from the sprint bank; keep 24-26 for steady state.",
            ),
            (
                "learning",
                "Legs-hips-arms on the drive, arms-hips-legs on the recovery; the erg is a rowing machine, not a seat.",
            ),
        ),
    ),
    Note(
        permalink="notes/fitness/shin-splints-rehab",
        title="Shin Splints Rehab Plan",
        tags=("fitness", "injury"),
        intro="The six-week plan that ended the shin splints era.",
        observations=(
            (
                "fact",
                "Two weeks off running plus daily calf raises (3x15, slow) and the pain stopped being daily.",
            ),
            (
                "learning",
                "The rehab plan that worked: rest, then calf and tibialis work, then graded return on soft surfaces.",
            ),
            (
                "rule",
                "Pain above 3/10 during return runs means the surface or the shoes are wrong; change one, not both.",
            ),
        ),
        relations=(("relates_to", "notes/fitness/half-marathon-training-2025"),),
    ),
    Note(
        permalink="notes/fitness/sleep-tracking-experiment",
        title="Sleep Tracking Experiment",
        tags=("fitness", "sleep"),
        intro="Eight weeks with the ring tracker; what actually moved the numbers.",
        observations=(
            (
                "metric",
                "Deep sleep up 23 minutes on average when dinner finished at least three hours before bed.",
            ),
            (
                "fact",
                "The tracker's sleep-stage accuracy is debatable, but the trend lines moved exactly when the habits changed.",
            ),
            (
                "learning",
                "Alcohol shows up as a heart-rate spike at 02:00 without fail; one glass is visible, two is a theme.",
            ),
        ),
        relations=(("relates_to", "notes/fitness/caffeine-cutoff-times"),),
    ),
    Note(
        permalink="notes/fitness/caffeine-cutoff-times",
        title="Caffeine Cutoff Times",
        tags=("fitness", "sleep"),
        intro="Half-life arithmetic applied to the espresso habit.",
        observations=(
            (
                "fact",
                "Caffeine half-life runs five to six hours; a 15:00 double still has a quarter of itself onboard at midnight.",
            ),
            (
                "learning",
                "Cutoff moved to 13:00 and sleep onset shortened by roughly 20 minutes within a week.",
            ),
            ("rule", "No espresso after the lunch veto; decaf exists and is fine."),
        ),
        relations=(("relates_to", "notes/fitness/sleep-tracking-experiment"),),
    ),
    Note(
        permalink="notes/fitness/hiking-gear-list",
        title="Hiking Gear List",
        tags=("fitness", "hiking", "someday"),
        intro="The kit that earned its place and the upgrades on the wishlist.",
        observations=(
            (
                "fact",
                "The 30 L pack with a proper hip belt beats the 45 L without one for anything under 12 hours.",
            ),
            (
                "someday",
                "Lightweight tent (under 1.5 kg) is the next buy; rental until then.",
            ),
            (
                "learning",
                "Merino base layers dry overnight; synthetic never quite manages the same trick.",
            ),
        ),
    ),
    Note(
        permalink="notes/fitness/desk-stretching-routine",
        title="Desk Worker Stretching Routine",
        tags=("fitness", "mobility"),
        intro="Five minutes every hour; what stops the neck-shoulder cascade.",
        observations=(
            (
                "fact",
                "Hourly chin tucks and shoulder blade squeezes reduced the end-of-day neck ache within two weeks.",
            ),
            (
                "learning",
                "The cascade starts with the eyes and the jaw; the neck is downstream, not upstream.",
            ),
            (
                "rule",
                "Calendar reminders for stretching get ignored after a week; tie the set to a natural break instead.",
            ),
        ),
        relations=(("relates_to", "notes/work/remote-ergonomics"),),
    ),
]

# --------------------------------------------------------------- reading (14)
NOTES += [
    Note(
        permalink="notes/reading/book-how-to-take-smart-notes",
        title="How to Take Smart Notes",
        note_type="book",
        tags=("reading", "note-taking"),
        intro="Ahrens on the Zettelkasten method; the parts that survived contact with practice.",
        observations=(
            (
                "learning",
                "The whole system runs on rewriting: literature notes written in your own words are retrieval practice disguised as summarizing.",
            ),
            (
                "fact",
                "Permanent notes are only ever made from literature notes, never straight from reading.",
            ),
            (
                "disagreement",
                "The digital-versus-paper debate in the book undersells search; a good permalink convention does the work the file system does.",
            ),
        ),
        relations=(("relates_to", "notes/reading/paper-spaced-repetition-scheduler"),),
    ),
    Note(
        permalink="notes/reading/book-deep-work",
        title="Deep Work",
        note_type="book",
        tags=("reading", "focus"),
        intro="Newport on attention as the scarce resource; what I kept, what I gave back.",
        observations=(
            (
                "fact",
                "The four-hour cap on real deep work per day matches the observed calendar; schedule accordingly.",
            ),
            (
                "learning",
                "Rituals beat willpower: same desk, same playlist, same shutdown line.",
            ),
            (
                "disagreement",
                "The 'reject email' advice ages badly; the scheduling of shallow work is the durable half.",
            ),
        ),
    ),
    Note(
        permalink="notes/reading/book-thinking-in-systems",
        title="Thinking in Systems",
        note_type="book",
        tags=("reading", "systems"),
        intro="Meadows on stocks, flows, and why interventions fail.",
        observations=(
            (
                "fact",
                "Stocks change through flows; every stabilization attempt that ignores inflow rates fails slowly.",
            ),
            (
                "learning",
                "The leverage-points ladder explains why parameter tweaks feel busy and change nothing.",
            ),
            ("favorite", "The bathtub chapter is the whole book in seven pages."),
        ),
    ),
    Note(
        permalink="notes/reading/book-ddia",
        title="Designing Data-Intensive Applications",
        note_type="book",
        tags=("reading", "research", "distributed"),
        intro="Kleppmann as the reference shelf; the chapters that keep earning rereads.",
        observations=(
            (
                "learning",
                "LSM-trees trade read amplification for write throughput; every compaction tuning story starts there.",
            ),
            (
                "fact",
                "Serializability is a guarantee about outcomes, not about lock implementation; the isolation chapter draws the map.",
            ),
            (
                "reference",
                "The consistency-model cheat sheet in chapter 9 is the page I keep returning to.",
            ),
        ),
        relations=(("relates_to", "notes/work/redwood-search-infra-decision"),),
    ),
    Note(
        permalink="notes/reading/book-philosophy-software-design",
        title="A Philosophy of Software Design",
        note_type="book",
        tags=("reading", "software"),
        intro="Ousterhout on complexity as the enemy; tactical vs strategic programming.",
        observations=(
            (
                "learning",
                "Complexity is anything that makes change hard; deep modules hide the most implementation behind the least interface.",
            ),
            (
                "fact",
                "The 'shallow interface, deep module' heuristic resolves most API reviews in one question.",
            ),
            (
                "disagreement",
                "Unit-test zealotry chapter overreaches; the deep-module advice does not depend on it.",
            ),
        ),
    ),
    Note(
        permalink="notes/reading/book-timeless-way",
        title="The Timeless Way of Building",
        note_type="book",
        tags=("reading", "design"),
        intro="Alexander on pattern language; the software connection everyone cites and few finish.",
        observations=(
            (
                "fact",
                "A pattern is a rule and a moral statement at once; that is why they compound into a language.",
            ),
            (
                "learning",
                "The quality without a name is alive in buildings whose proportions invite lingering; the same test works for tools.",
            ),
        ),
    ),
    Note(
        permalink="notes/reading/paper-attention-is-all-you-need",
        title="Attention Is All You Need — Paper Notes",
        note_type="paper",
        tags=("reading", "research", "ml"),
        intro="The transformer paper, read for the architecture decisions rather than the folklore.",
        observations=(
            (
                "fact",
                "Multi-head attention with eight heads and scaled dot-product scores; the scaling factor is the model dimension's square root.",
            ),
            (
                "learning",
                "Positional encodings are the only place sequence order enters; remove them and the model is a bag of tokens.",
            ),
            (
                "question",
                "How much of the training-cost win was architecture versus hardware fit? The paper measures one, claims both.",
            ),
        ),
        relations=(("relates_to", "notes/reading/paper-graphrag-notes"),),
    ),
    Note(
        permalink="notes/reading/paper-spaced-repetition-scheduler",
        title="Spaced Repetition Scheduler — Paper Notes",
        note_type="paper",
        tags=("reading", "research", "learning"),
        intro="Notes on FSRS-style schedulers; why desired retention beats fixed intervals.",
        observations=(
            (
                "fact",
                "Modern schedulers optimize against a forgetting curve with a target recall (0.9 default) instead of fixed intervals.",
            ),
            (
                "learning",
                "Active recall testing is the mechanism, spacing is the schedule; flashcards without retrieval effort are re-reading with extra steps.",
            ),
            (
                "fact",
                "Scheduler parameter drift: re-estimating from personal review logs beat the defaults within two months of data.",
            ),
        ),
        relations=(("relates_to", "notes/reading/book-how-to-take-smart-notes"),),
    ),
    Note(
        permalink="notes/reading/paper-graphrag-notes",
        title="GraphRAG Paper Notes",
        note_type="paper",
        tags=("reading", "research", "ml"),
        intro="Community-detection over a knowledge graph as retrieval context; notes on what it buys.",
        observations=(
            (
                "fact",
                "GraphRAG pre-computes community summaries so global questions stop retrieving the wrong neighborhood.",
            ),
            (
                "learning",
                "The win is for sense-making questions, not factoid lookup; the eval split should match the use.",
            ),
        ),
        relations=(("relates_to", "notes/reading/paper-attention-is-all-you-need"),),
    ),
    Note(
        permalink="notes/reading/zettelkasten-tag-taxonomy",
        title="Zettelkasten Tag Taxonomy",
        tags=("reading", "note-taking"),
        intro="How tags earn their keep in the archive; the rule that stopped the pile.",
        observations=(
            (
                "rule",
                "Maximum four tags per note, drawn from the observation category list; anything broader is a folder, not a tag.",
            ),
            (
                "learning",
                "Tags that answer 'what is this about?' rot; tags that answer 'when would I search this?' survive.",
            ),
            (
                "learning",
                "Reviewing tag pages monthly is the retrieval practice that keeps the archive findable — the notes only compound if they get revisited.",
            ),
        ),
        relations=(("relates_to", "notes/meta/observation-taxonomy"),),
    ),
    Note(
        permalink="notes/reading/reading-list-2026",
        title="Reading List 2026",
        tags=("reading", "someday"),
        intro="The queue, in the order the mood is likely to arrive.",
        observations=(
            (
                "someday",
                "Queued for next year: Seeing Like a State; The Craftsman (Sennett); The Making of the Atomic Bomb; a Moby-Dick reread.",
            ),
            (
                "someday",
                "The queue is capped at five; adding requires finishing or deleting one.",
            ),
        ),
    ),
    Note(
        permalink="notes/reading/audiobook-commute-rotation",
        title="Audiobook Commute Rotation",
        tags=("reading", "habits"),
        intro="What plays at what speed, and why fiction gets the 1.3x treatment.",
        observations=(
            (
                "fact",
                "Fiction at 1.3x, nonfiction at 1.15x; faster and retention drops off the commute cliff.",
            ),
            (
                "learning",
                "Two books in parallel (one fiction, one work) beat one at a time; the switch marks the commute's halves.",
            ),
        ),
    ),
    Note(
        permalink="notes/reading/book-club-september",
        title="Book Club: September Pick",
        tags=("reading", "people"),
        intro="Piranesi by Susanna Clarke; the questions prepared for the session.",
        observations=(
            (
                "fact",
                "September pick is Piranesi; host is Tom, questions due the Sunday before.",
            ),
            (
                "question",
                "Prepared question: is the House a home or a trap, and does the answer depend on the narrator's memory loss?",
            ),
        ),
        relations=(("relates_to", "notes/people/tom-okafor"),),
    ),
    Note(
        permalink="notes/reading/highlights-capture-system",
        title="Reading Highlights Capture",
        tags=("reading", "note-taking"),
        intro="From highlight to note without the read-later graveyard.",
        observations=(
            (
                "fact",
                "Highlights export weekly into the review queue; anything not rewritten within a month gets dropped deliberately.",
            ),
            (
                "learning",
                "The rewrite step is where the value is; highlights themselves are receipts, not knowledge.",
            ),
        ),
        relations=(("relates_to", "notes/reading/book-how-to-take-smart-notes"),),
    ),
]

# ------------------------------------------------------------------ home (12)
NOTES += [
    Note(
        permalink="notes/home/heater-winterizing",
        title="Heater Winterizing Checklist",
        tags=("home", "planning"),
        intro="The autumn loop that keeps the house warm and the gas bill explainable.",
        observations=(
            (
                "fact",
                "Furnace filter size is 20x25x1; spares live in the hallway closet, top shelf.",
            ),
            (
                "planning",
                "Bleed radiators after the first cold night, not before; the system needs to be running to show the air pockets.",
            ),
            (
                "learning",
                "Radiator key goes in the toolbox drawer marked 'flat things', which is where the torx keys also live.",
            ),
            (
                "maintenance",
                "Draft audit with the candle trick every October; the window seals last about five years.",
            ),
        ),
    ),
    Note(
        permalink="notes/home/washer-drum-bearing",
        title="Washer Drum Bearing Repair",
        tags=("home", "repair"),
        intro="The drum roar diagnosis and the repair that followed; parts, tools, and the verdict.",
        observations=(
            (
                "fact",
                "Bearing kit part number DC97-17090B fits the model; the drum tool rental was 15 EUR for the weekend.",
            ),
            (
                "learning",
                "The roar on spin cycle was the tub bearing, not the shock absorbers; spinning the drum by hand with the belt off confirmed it.",
            ),
            (
                "expense",
                "Repair cost 62 EUR in parts versus 400 EUR for a service call; two evenings of work.",
            ),
            (
                "learning",
                "The rear shell gasket is single-use; buy two and keep the spare.",
            ),
        ),
    ),
    Note(
        permalink="notes/home/soil-test-results",
        title="Garden Soil Test Results",
        tags=("home", "garden"),
        intro="What the lab said about the beds and what went into the ground afterwards.",
        observations=(
            (
                "fact",
                "pH measured 6.2 in the vegetable beds; the lab recommendation is 5 kg lime per 100 square meters, split over two applications.",
            ),
            (
                "fact",
                "Phosphorus is high (over-fertilizing past years), nitrogen low; the fix is compost and nitrogen, no more P.",
            ),
            (
                "learning",
                "Sample six cores per bed at 15 cm depth, mixed; the single-shovel sample last year misled the lime rate.",
            ),
        ),
        relations=(("relates_to", "notes/home/tomato-varieties-2025"),),
    ),
    Note(
        permalink="notes/home/tomato-varieties-2024",
        title="Tomato Varieties 2024",
        tags=("home", "garden"),
        intro="The year's variety trial; the winner was decided by the kids, not the scale.",
        observations=(
            (
                "fact",
                "Sungold was the standout performer: earliest to ripen, most fruit per plant, first choice of every taste panel.",
            ),
            (
                "learning",
                "Stupice kept setting fruit in the cold snap; Black Krim sulked and dropped blossoms.",
            ),
            (
                "metric",
                "Yield: 14 kg total across nine plants; the Sungolds alone were 6 kg.",
            ),
        ),
        relations=(("relates_to", "notes/home/tomato-varieties-2025"),),
    ),
    Note(
        permalink="notes/home/tomato-varieties-2025",
        title="Tomato Varieties 2025",
        tags=("home", "garden"),
        intro="Second year of the variety trial; Sungold keeps the crown and Black Krim gets one more chance.",
        observations=(
            (
                "fact",
                "Both Sungold and Black Krim planted again; Sungold for the yield, Black Krim for the sandwich slices.",
            ),
            (
                "learning",
                "Hardening off seedlings in the cold frame for ten days moved planting out to late May safely.",
            ),
            (
                "fact",
                "Black Krim cracked in the August rain; mulch earlier next year, the soil dried unevenly.",
            ),
        ),
        relations=(("relates_to", "notes/home/tomato-varieties-2024"),),
    ),
    Note(
        permalink="notes/home/breaker-panel-labels",
        title="Breaker Panel Labeling",
        tags=("home", "electrical", "maintenance"),
        intro="The panel map, verified the loud way; which breaker actually runs what.",
        observations=(
            (
                "fact",
                "The kitchen circuit is on breaker B7; the garage outlets are on B2, and the bathroom fan shares B4 with the hallway lights.",
            ),
            (
                "learning",
                "Label after testing, never from the previous owner's labels; two of six were wrong and one was dangerous.",
            ),
            (
                "todo",
                "Print a laminated copy for the inside of the panel door and a flat copy in the household binder.",
            ),
        ),
    ),
    Note(
        permalink="notes/home/gutter-inspection",
        title="Roof and Gutter Inspection",
        tags=("home", "maintenance"),
        intro="Twice a year, from the ladder, with a phone camera; the checklist that catches the small stuff.",
        observations=(
            (
                "fact",
                "Gutters cleaned and inspected every spring and autumn; the ash tree by the corner fills the left run every October.",
            ),
            (
                "learning",
                "Downspout discharge is the real test: a hose at the top should show clear flow at the foot within a minute.",
            ),
            (
                "maintenance",
                "Check the flashing around the chimney boot; the sealant is a five-year consumable, not a fixture.",
            ),
        ),
    ),
    Note(
        permalink="notes/home/smoke-detector-batteries",
        title="Smoke Detector Battery Rotation",
        tags=("home", "maintenance", "safety"),
        intro="The rotation that means no 03:00 chirps and no dead detectors.",
        observations=(
            (
                "rule",
                "Replace all detector batteries when the clocks change, twice a year; the chirp is the system's failure mode, not its reminder.",
            ),
            (
                "fact",
                "Five detectors: hallway, both bedrooms, kitchen, basement; the kitchen one is the photoelectric type, the rest are ionization.",
            ),
            (
                "learning",
                "Test button after every battery swap; one detector from 2019 failed the test outright and was replaced.",
            ),
        ),
    ),
    Note(
        permalink="notes/home/boiler-pressure-diary",
        title="Boiler Pressure Diary",
        tags=("home", "maintenance"),
        intro="What the gauge says across seasons, and when to worry.",
        observations=(
            (
                "fact",
                "Cold pressure should read 1.2 bar; the gauge drifted to 0.6 in November and the refill loop fixed it.",
            ),
            (
                "learning",
                "Pressure climbing over 2.5 bar hot means the expansion vessel has failed, not a leak; check the vessel valve before calling.",
            ),
            (
                "maintenance",
                "Log the cold pressure monthly during heating season; the trend catches the slow vessel failures.",
            ),
        ),
    ),
    Note(
        permalink="notes/home/french-cleat-shelf",
        title="French Cleat Shelf Build",
        tags=("home", "woodworking"),
        intro="The garage wall system; one saw cut angle, endless re-hanging.",
        observations=(
            (
                "fact",
                "Cleats ripped at 15 degrees on the table saw; plywood strips 10 cm wide carry the rated weight easily.",
            ),
            (
                "learning",
                "Screwing into the studs through the cleat, not the ply, is what holds 30 kg of tools without ceremony.",
            ),
            (
                "todo",
                "Two more rails along the north wall; the current rail filled up in a weekend.",
            ),
        ),
    ),
    Note(
        permalink="notes/home/garage-bike-rack",
        title="Garage Bike Rack",
        tags=("home", "garage"),
        intro="Ceiling pulleys for the bikes; the winter clearance problem solved for 40 EUR.",
        observations=(
            (
                "fact",
                "Two ceiling pulleys take the bikes flat against the ceiling; the door still opens with 10 cm to spare.",
            ),
            (
                "learning",
                "Anchor the pulleys into the joists, not the drywall; the first install dropped a bike a hand-width before stopping.",
            ),
            (
                "todo",
                "Mark the joist positions on a tape strip inside the garage cabinet — three more hanging projects planned.",
            ),
        ),
        relations=(("relates_to", "notes/home/french-cleat-shelf"),),
    ),
    Note(
        permalink="notes/home/paint-colors",
        title="House Paint Colors",
        tags=("home", "decorating"),
        intro="The palette decisions, so the touch-up cans match in five years.",
        observations=(
            (
                "fact",
                "Hallway is 'Whispering Cloud' (NCS S 1002-Y), trim is pure white matte; the living room stays the warm gray.",
            ),
            (
                "learning",
                "One coat of good primer beats two coats of cheap paint; the hallway took three attempts to learn that.",
            ),
            (
                "todo",
                "Write the paint codes on the can lids themselves; the binder page went missing once already.",
            ),
        ),
    ),
]

# --------------------------------------------------------------- finance (10)
NOTES += [
    Note(
        permalink="notes/finance/budget-envelope-system",
        title="Envelope Budget System",
        tags=("finance", "planning"),
        intro="The monthly envelopes, digital but old-fashioned; where the limits actually are.",
        observations=(
            (
                "fact",
                "Food envelope caps at 500 EUR per month; the restaurant sub-envelope inside it caps at 150 EUR.",
            ),
            (
                "planning",
                "Six envelopes: food, transport, home, gifts, hobbies, buffer; the buffer absorbs overruns and gets reviewed monthly.",
            ),
            (
                "learning",
                "Envelope budgets work when overspend is visible within days; the weekly 10-minute review is the actual mechanism.",
            ),
        ),
    ),
    Note(
        permalink="notes/finance/taxes-filing-2024",
        title="Tax Filing 2024",
        tags=("finance", "taxes"),
        intro="Filed in April; what was claimed, what was learned for next year.",
        observations=(
            (
                "fact",
                "Filed on April 10; the home-office deduction covered the dedicated room at workspace rate.",
            ),
            (
                "learning",
                "The commute-mileage log is the one record that survives an audit; keep it monthly, not in April.",
            ),
            (
                "expense",
                "Prepared by hand this year instead of the accountant; saved 240 EUR and one Saturday.",
            ),
        ),
        relations=(("relates_to", "notes/finance/taxes-filing-2025"),),
    ),
    Note(
        permalink="notes/finance/taxes-filing-2025",
        title="Tax Filing 2025",
        tags=("finance", "taxes", "planning"),
        intro="The planning note for the 2025 filing; deadlines and the December move.",
        observations=(
            (
                "planning",
                "Prepay the property tax instalment in December to pull the deduction into the 2025 tax year.",
            ),
            (
                "fact",
                "Filing window opens in March; the pre-filled return needs the dividend statements from the bank by February.",
            ),
            (
                "todo",
                "Collect the charity receipts into the January folder as they arrive, not in April.",
            ),
        ),
        relations=(("relates_to", "notes/finance/taxes-filing-2024"),),
    ),
    Note(
        permalink="notes/finance/index-fund-allocation",
        title="Index Fund Allocation",
        tags=("finance", "investing"),
        intro="The boring allocation on purpose; what is where and why.",
        observations=(
            (
                "fact",
                "Split is 70 percent global equity index, 20 percent bonds, 10 percent cash buffer.",
            ),
            (
                "decision",
                "Chose one global fund over regional slices; rebalancing slices was busywork with no measured benefit.",
            ),
            (
                "learning",
                "The allocation matters more than the fund pick; fee differences of 0.05 percent are noise, allocation drift is not.",
            ),
        ),
        relations=(("relates_to", "notes/finance/rebalance-calendar"),),
    ),
    Note(
        permalink="notes/finance/retirement-contributions",
        title="Retirement Contribution Notes",
        tags=("finance", "investing"),
        intro="How much goes into retirement accounts and the percentage rules.",
        observations=(
            (
                "fact",
                "Contribution is 12 percent of gross salary into the retirement account; the employer match adds 5 percent on top.",
            ),
            (
                "planning",
                "Raise the rate by one percentage point every January salary; the standing instruction lives at the payroll portal.",
            ),
            (
                "learning",
                "The match is a 100 percent return up to the cap; maxing the match precedes every other investing decision.",
            ),
        ),
    ),
    Note(
        permalink="notes/finance/rebalance-calendar",
        title="Rebalance Calendar",
        tags=("finance", "investing", "planning"),
        intro="When the portfolio gets touched, and when it does not.",
        observations=(
            (
                "planning",
                "Rebalance once a year in January, plus a check if any sleeve drifts five percentage points from target.",
            ),
            (
                "rule",
                "No mid-year trades on headlines; the calendar exists to outvote the news feed.",
            ),
            (
                "fact",
                "Last January's rebalance moved 3 percent from equity to bonds; the drift had come entirely from equity growth.",
            ),
        ),
        relations=(("relates_to", "notes/finance/index-fund-allocation"),),
    ),
    Note(
        permalink="notes/finance/credit-card-rewards",
        title="Credit Card Rewards Setup",
        tags=("finance", "someday"),
        intro="Which card pays for what; the setup behind the points habit.",
        observations=(
            (
                "someday",
                "Compare the two travel cards' insurance coverage properly before the trip; the current card's rental coverage is thin.",
            ),
            (
                "fact",
                "All spending routes through one rewards card paid in full monthly; the debit card is the fallback, not the default.",
            ),
            (
                "learning",
                "Rewards only make sense after the envelope budget; points earned by overspending are a discount on a loss.",
            ),
        ),
        relations=(("relates_to", "notes/travel/travel-rewards-strategy"),),
    ),
    Note(
        permalink="notes/finance/emergency-fund-threshold",
        title="Emergency Fund Threshold",
        tags=("finance", "planning"),
        intro="The number that buys sleep, and where it sits.",
        observations=(
            (
                "fact",
                "Emergency fund floor is six months of fixed costs, currently 18,000 EUR, parked in instant-access savings.",
            ),
            (
                "decision",
                "Six months, not three: the household has two freelance incomes; employed years used to run three.",
            ),
            (
                "learning",
                "The fund is for bad months, not bargains; every raid needs a refill plan within a page.",
            ),
        ),
    ),
    Note(
        permalink="notes/finance/fx-transfer-fees",
        title="Currency Transfer Fee Comparison",
        tags=("finance", "tools"),
        intro="What moving money across currencies actually costs, service by service.",
        observations=(
            (
                "fact",
                "Wise beat the bank wire by 28 EUR on a 1,000 EUR transfer; the bank's cut hides in the exchange rate, not the fee line.",
            ),
            (
                "learning",
                "Compare the total received, never the fee; the rate markup is the fee.",
            ),
        ),
    ),
    Note(
        permalink="notes/finance/insurance-deductible-compare",
        title="Insurance Deductible Comparison",
        tags=("finance", "insurance"),
        intro="High deductible or low; the arithmetic that decided it.",
        observations=(
            (
                "fact",
                "Raising the home insurance deductible from 150 to 600 EUR cut the premium by 110 EUR a year; the break-even is under four years.",
            ),
            (
                "decision",
                "Kept the health deductible low; the usage pattern is frequent and small, the opposite of the home profile.",
            ),
            (
                "learning",
                "Insurance is for the un-affordable, not the annoying; deductible sizing should match the cash cushion.",
            ),
        ),
    ),
]

# ---------------------------------------------------------------- tools (12)
NOTES += [
    Note(
        permalink="notes/tools/nvim-keymaps",
        title="Neovim Keymap Cheatsheet",
        tags=("tools", "nvim"),
        intro="The keymaps I actually use, not the ones the tutorials perform.",
        observations=(
            (
                "fact",
                "Leader is mapped to Space; gd for definition, gr for references, K for hover.",
            ),
            (
                "learning",
                "Rebinding the useful-but-far keys (/, :, explorer) within one finger's travel was the actual productivity move.",
            ),
            (
                "todo",
                "Try flash.nvim for jump motions; the current hop setup needs two keys too many.",
            ),
        ),
    ),
    Note(
        permalink="notes/tools/docker-compose-local",
        title="Docker Compose Local Stack",
        tags=("tools", "docker"),
        intro="The local development stack in one file; what runs and on which ports.",
        observations=(
            (
                "fact",
                "Stack is postgres:16 on 5432 and redis:7 on 6379; the compose network is named 'devnet' and everything joins by service name.",
            ),
            (
                "learning",
                "Named volumes beat bind mounts for database data on macOS; the bind-mount case is only for init scripts.",
            ),
            (
                "todo",
                "Add the object-storage container (minio) so the image pipeline can run offline.",
            ),
        ),
    ),
    Note(
        permalink="notes/tools/tmux-session-names",
        title="Tmux Session Naming",
        tags=("tools", "tmux"),
        intro="One session per project, named so the switcher menu reads like a desk.",
        observations=(
            (
                "fact",
                "Prefix is C-a (not C-b); session names are the project directory in lowercase, no prefixes.",
            ),
            (
                "learning",
                "Named windows beat named panes; the pane title changes too fast to be a navigation target.",
            ),
            (
                "todo",
                "Share the resurrect plugin config between work and personal machines; the manual relaunch ritual is stale.",
            ),
        ),
    ),
    Note(
        permalink="notes/tools/shell-aliases-migration",
        title="Shell Aliases Migration",
        tags=("tools", "shell"),
        intro="Moving aliases into the sourced directory; the old .zshrc is now a table of contents.",
        observations=(
            (
                "fact",
                "Aliases live in ~/.zshrc.d/30-aliases.zsh now; the rc file sources the directory in sorted order.",
            ),
            (
                "learning",
                "One file per topic (git, docker, kubectl) beats one giant alias dump; the diff reviews read like changelogs.",
            ),
            (
                "todo",
                "Audit for dead aliases monthly; ten of the sixty pointed at deleted tools.",
            ),
        ),
        relations=(("relates_to", "notes/tools/dotfiles-bootstrap"),),
    ),
    Note(
        permalink="notes/tools/dotfiles-bootstrap",
        title="Dotfiles Bootstrap Notes",
        tags=("tools", "dotfiles"),
        intro="How a new machine becomes mine in under an hour.",
        observations=(
            (
                "fact",
                "GNU stow manages packages: zsh, nvim, tmux, git each a package; bootstrap is clone, stow, done.",
            ),
            (
                "learning",
                "Secrets never enter the dotfiles repo; a private template file plus a local env file keeps the public repo clean.",
            ),
            (
                "todo",
                "Write the one-line bootstrap script and pin it in the README; three machines, three slightly different setups.",
            ),
        ),
        relations=(("relates_to", "notes/tools/shell-aliases-migration"),),
    ),
    Note(
        permalink="notes/tools/mac-window-management",
        title="Window Management Setup",
        tags=("tools", "macos"),
        intro="Keyboard-driven tiling on macOS; the shortcuts and the snap rules.",
        observations=(
            (
                "fact",
                "Left-half is Alt-Cmd-Left, right-half Alt-Cmd-Right, maximize Alt-Cmd-Enter; thirds exist but never get used.",
            ),
            (
                "learning",
                "Two-window discipline (editor + terminal) beats six overlapping windows; the tiling tool just enforces it.",
            ),
        ),
    ),
    Note(
        permalink="notes/tools/backup-321-strategy",
        title="3-2-1 Backup Strategy",
        tags=("tools", "backup", "maintenance"),
        intro="Three copies, two media, one offsite; the actual implementation.",
        observations=(
            (
                "fact",
                "Restic to local NAS plus Backblaze B2, nightly at 02:00; photos are the only set that changes daily.",
            ),
            (
                "maintenance",
                "Restore drill every quarter: pull one random file and one whole folder; the drill caught the stale B2 key in March.",
            ),
            (
                "learning",
                "A backup without a tested restore is a hope, not a backup; the quarterly drill is the strategy.",
            ),
        ),
    ),
    Note(
        permalink="notes/tools/password-manager-dedupe",
        title="Password Manager Dedupe",
        tags=("tools", "security"),
        intro="Cleaning up the vault; duplicates, dead accounts, and the 2FA split.",
        observations=(
            (
                "fact",
                "Dedupe pass merged 41 duplicate entries and deleted 63 accounts for services that no longer exist.",
            ),
            (
                "learning",
                "2FA TOTP codes stay in the manager except for the three accounts where recovery depends on the manager itself.",
            ),
            (
                "todo",
                "Share the emergency-access setup with one person and test the recovery path end to end.",
            ),
        ),
    ),
    Note(
        permalink="notes/tools/email-inbox-rules",
        title="Inbox Rules Audit",
        tags=("tools", "email"),
        intro="The rules that keep the inbox at zero-ish, audited and pruned.",
        observations=(
            (
                "fact",
                "Eight rules auto-label newsletters, receipts, and the two mailing lists that matter; everything else lands unsorted on purpose.",
            ),
            (
                "learning",
                "Rules that file things into folders die quietly; labels with an unread count survive.",
            ),
            (
                "todo",
                "Unsubscribe from five newsletters per audit; the rule audit is also the subscription audit.",
            ),
        ),
    ),
    Note(
        permalink="notes/tools/pdf-ocr-pipeline",
        title="PDF OCR Pipeline",
        tags=("tools", "documents"),
        intro="The scan-to-searchable pipeline for the paper mountain.",
        observations=(
            (
                "fact",
                "ocrmypdf --skip-text --deskew --language eng+fin converts the scanner output; the script watches the scans folder.",
            ),
            (
                "learning",
                "Running OCR with --skip-text makes re-runs free; without it the pipeline doubles every page's work.",
            ),
            (
                "todo",
                "Add a checksum ledger so re-scans do not duplicate pages in the archive.",
            ),
        ),
    ),
    Note(
        permalink="notes/tools/calendar-time-blocking",
        title="Calendar Time Blocking",
        tags=("tools", "planning"),
        intro="Ninety-minute blocks, mornings only; the calendar rules that survived.",
        observations=(
            (
                "planning",
                "Mornings are two 90-minute maker blocks; afternoons stay meeting-shaped.",
            ),
            (
                "fact",
                "Blocked time gets honored about 70 percent of days; unblocked mornings get consumed 100 percent of the time.",
            ),
            (
                "learning",
                "Blocks with a named deliverable beat blocks named 'work'; the title is the test.",
            ),
        ),
        relations=(("relates_to", "notes/work/meeting-cadence-experiment"),),
    ),
    Note(
        permalink="notes/tools/terminal-prompt-config",
        title="Terminal Prompt Config",
        tags=("tools", "shell"),
        intro="The starship prompt setup; informative, two lines, no ASCII art.",
        observations=(
            (
                "fact",
                "Starship two-line prompt: directory + git status on line one, prompt char on line two; the git segment shows dirty count.",
            ),
            (
                "learning",
                "A prompt that renders in under 50 ms is a feature; anything slower makes every command feel heavy.",
            ),
        ),
    ),
]

# --------------------------------------------------------------- people (10)
NOTES += [
    Note(
        permalink="notes/people/maya-chen",
        title="Maya Chen",
        note_type="person",
        tags=("people", "climbing"),
        intro="Colleague and midweek climbing partner; product manager on Redwood.",
        observations=(
            (
                "fact",
                "Maya prefers climbing Wednesdays at 18:00, and only the bouldering wall; the rope gym is for weekends.",
            ),
            (
                "fact",
                "She is the product manager on Redwood; route planning questions route through her.",
            ),
            (
                "preference",
                "Coffee orders: flat white, oat milk, no sugar; remembers birthdays better than anyone I know.",
            ),
        ),
        relations=(("relates_to", "notes/work/redwood-launch-retro-2024"),),
    ),
    Note(
        permalink="notes/people/jonas-weber",
        title="Jonas Weber",
        note_type="person",
        tags=("people", "contractor"),
        intro="The carpenter who did the garage; invoicing and scheduling notes.",
        observations=(
            (
                "fact",
                "Invoices on net-30 terms, VAT shown separately; the garage work came in two invoices, one per phase.",
            ),
            ("fact", "Books jobs six weeks out; weekdays only, no evenings."),
            (
                "preference",
                "Prefers a phone call to any messaging app; texts get lost between jobs.",
            ),
        ),
        relations=(("relates_to", "notes/home/garage-bike-rack"),),
    ),
    Note(
        permalink="notes/people/priya-natarajan",
        title="Priya Natarajan",
        note_type="person",
        tags=("people", "mentoring"),
        intro="Mentor since the staff-engineer push started; the monthly conversation.",
        observations=(
            (
                "fact",
                "Meets monthly, first Monday, 30 minutes, one agenda item prepared by me.",
            ),
            (
                "learning",
                "Her standing advice: write the decision down before asking for the opinion; the question changes shape.",
            ),
            (
                "fact",
                "She moved to the platform org in the spring; the promotion-committee view she offers is current, not folklore.",
            ),
        ),
        relations=(("relates_to", "notes/work/perf-review-promo-case"),),
    ),
    Note(
        permalink="notes/people/tom-okafor",
        title="Tom Okafor",
        note_type="person",
        tags=("people", "book-club"),
        intro="Book club host and the person who picks well.",
        observations=(
            (
                "fact",
                "Tom hosts book club and picks the September rotation; his picks run literary and short.",
            ),
            (
                "preference",
                "Bring nothing, cook nothing; he means it, the potluck offer has been declined three times.",
            ),
        ),
        relations=(("relates_to", "notes/reading/book-club-september"),),
    ),
    Note(
        permalink="notes/people/elena-rossi",
        title="Elena Rossi",
        note_type="person",
        tags=("people", "travel"),
        intro="Friend in Lisbon; the person who knows which tasca is real.",
        observations=(
            (
                "fact",
                "Elena lives in the Graca district and keeps a standing lunch table the first Friday of the month.",
            ),
            (
                "fact",
                "She works at the Porto wine house that supplies the Douro quintas; tastings there are by her introduction only.",
            ),
            (
                "preference",
                "Sends postcards, never emails; reply in kind or she notices.",
            ),
        ),
        relations=(("relates_to", "notes/travel/lisbon-food-walks"),),
    ),
    Note(
        permalink="notes/people/family-gift-ideas",
        title="Family Gift Ideas",
        tags=("people", "someday"),
        intro="The running list, so December is not a scramble.",
        observations=(
            (
                "someday",
                "Mom: the ceramics class voucher (confirmed twice, never bought); brother: telescope collimation kit.",
            ),
            (
                "someday",
                "Dad says no gifts, means it, and still wants the annual photo book; the photo book is the gift.",
            ),
        ),
    ),
    Note(
        permalink="notes/people/book-club-roster",
        title="Book Club Roster",
        tags=("people", "book-club"),
        intro="Who comes, who hosts, who owes a pick.",
        observations=(
            (
                "fact",
                "Roster: Tom (host, Sep), Ingrid (Oct), me (Nov), Sami (Dec); no-shows twice means a rest month, by agreement.",
            ),
            (
                "planning",
                "Hosting rotation runs by month; the pick passes with the hosting.",
            ),
        ),
        relations=(("relates_to", "notes/people/tom-okafor"),),
    ),
    Note(
        permalink="notes/people/neighbor-tool-lending",
        title="Neighbor Tool Lending",
        tags=("people", "neighborhood"),
        intro="The shared-shed arrangement with the downstairs neighbor; what works.",
        observations=(
            (
                "fact",
                "The lending arrangement: my ladder and pressure washer, his tile saw and concrete mixer; the ledger is a shared note, not a contract.",
            ),
            (
                "learning",
                "Lending works when the return has a date attached; open-ended loans strain both the tool and the neighbor.",
            ),
        ),
    ),
    Note(
        permalink="notes/people/mentor-monthly-sync",
        title="Mentor Monthly Sync",
        tags=("people", "mentoring", "planning"),
        intro="The standing agenda for the Priya sessions; what makes the half hour count.",
        observations=(
            (
                "planning",
                "Standing agenda: one decision reviewed, one question prepared, one commitment made; anything else is coffee talk.",
            ),
            (
                "fact",
                "Syncs run the first Monday; missed sessions are not rescheduled, the next one just absorbs the topic.",
            ),
            (
                "learning",
                "The commitment line at the end is the part that changed my year; accountability with a witness.",
            ),
        ),
        relations=(("relates_to", "notes/people/priya-natarajan"),),
    ),
    Note(
        permalink="notes/people/tuesday-run-club",
        title="Tuesday Run Club Contacts",
        tags=("people", "running"),
        intro="Who shows up and at what pace; the contacts behind the weekly run.",
        observations=(
            (
                "fact",
                "Regulars: Anni (pace 5:20/km), Karim (5:45), and Liisa (6:15, brings the route); start is the kiosk at 17:45.",
            ),
            (
                "fact",
                "The group chat is on Signal, named 'Kioski Klastteri'; route posts Tuesday noon.",
            ),
        ),
        relations=(("relates_to", "notes/fitness/half-marathon-training-2025"),),
    ),
]

# --------------------------------------------------------------- hobbies (12)
NOTES += [
    Note(
        permalink="notes/hobbies/film-developing-log-2024",
        title="Film Developing Log 2024",
        tags=("hobbies", "photography"),
        intro="Every roll of 2024, chemistry and times; the year of D-76 discipline.",
        observations=(
            (
                "recipe",
                "Tri-X 400 in D-76 1+1 at 20C: 11 minutes 45 seconds, five inversions first, three every minute after.",
            ),
            (
                "metric",
                "Thirty-one rolls developed in 2024; the dud rate was two rolls, both from a tired developer.",
            ),
            (
                "learning",
                "Developer temperature swings show up as fog first, contrast second; a water bath beats guessing.",
            ),
        ),
        relations=(("relates_to", "notes/hobbies/film-developing-log-2025"),),
    ),
    Note(
        permalink="notes/hobbies/film-developing-log-2025",
        title="Film Developing Log 2025",
        tags=("hobbies", "photography"),
        intro="The year of Rodinal experiments; stand development and what it does to grain.",
        observations=(
            (
                "recipe",
                "HP5+ 400 in Rodinal 1+50 semi-stand: one minute initial, then two gentle inversions at 30 minutes, done at 60.",
            ),
            (
                "metric",
                "Twenty-six rolls in 2025; the semi-stand rolls were keepers at a higher rate than the agitation rolls.",
            ),
            (
                "learning",
                "Semi-stand gives glowy highlights and brutal grain on midtones; perfect for fog, wrong for portraits.",
            ),
        ),
        relations=(("relates_to", "notes/hobbies/film-developing-log-2024"),),
    ),
    Note(
        permalink="notes/hobbies/star-trail-settings",
        title="Star Trail Photo Settings",
        tags=("hobbies", "photography", "astro"),
        intro="The recipe for the trail composites; frames, intervals, and the stacking trick.",
        observations=(
            (
                "recipe",
                "Thirty-second exposures at ISO 800, f/2.8, 240 frames stacked; interval timer at 35 seconds keeps the gaps invisible.",
            ),
            (
                "fact",
                "The 500 rule does not apply when stacking trails; individual frames stay short enough to keep the stars points.",
            ),
            (
                "learning",
                "Shoot north for circles, south for sweeps; the composite decides before the tripod leaves the car.",
            ),
        ),
    ),
    Note(
        permalink="notes/hobbies/guitar-barre-chords",
        title="Barre Chord Drills",
        tags=("hobbies", "music", "guitar"),
        intro="The drills that made the F chord stop being a joke.",
        observations=(
            (
                "fact",
                "Ten minutes daily: barre pressure laddered fret by fret, 1st to 12th, without the strumming hand.",
            ),
            (
                "learning",
                "Rolling the index finger back onto its bony edge fixed the buzz; pressure was never the problem, angle was.",
            ),
            (
                "metric",
                "Day 40: clean two-minute F to Bm changes at 60 bpm; the metronome does not lie.",
            ),
        ),
    ),
    Note(
        permalink="notes/hobbies/guitar-pedalboard-order",
        title="Pedalboard Signal Order",
        tags=("hobbies", "music", "guitar"),
        intro="The chain and the reasons; what goes before what and why the rules bend.",
        observations=(
            (
                "fact",
                "Chain order: tuner, wah, compressor, overdrive, delay, reverb; the tuner first so it sees the clean signal.",
            ),
            (
                "learning",
                "Delay before reverb keeps the repeats from washing out; reversing them turns solos into soup.",
            ),
            (
                "preference",
                "The compressor before overdrive evens the pick attack; after, it flattens the dynamics the pedal creates.",
            ),
        ),
        relations=(("relates_to", "notes/hobbies/guitar-barre-chords"),),
    ),
    Note(
        permalink="notes/hobbies/board-game-catalog",
        title="Board Game Catalog",
        tags=("hobbies", "someday"),
        intro="What is on the shelf and what is on the wishlist; the one-in rule.",
        observations=(
            (
                "fact",
                "Shelf: Cascadia, Wingspan, Spirit Island, Carcassonne; Cascadia has the most plays by a factor of three.",
            ),
            (
                "someday",
                "Wishlist: Ark Nova, Heat: Pedal to the Metal; the rule is one in, one out — the shelf is full.",
            ),
        ),
    ),
    Note(
        permalink="notes/hobbies/chess-opening-repertoire",
        title="Chess Opening Repertoire",
        tags=("hobbies", "chess"),
        intro="The response tree, deliberately narrow; what I play against e4 and d4.",
        observations=(
            (
                "fact",
                "Against e4: Caro-Kann; against d4: Queen's Gambit Declined; the repertoire fits on one page on purpose.",
            ),
            (
                "learning",
                "Two openings studied deeply beat six studied shallowly; the rating agreed after four months.",
            ),
            (
                "todo",
                "Drill the Caro-Kann advance variation endgames; that is where the lost games go to die.",
            ),
        ),
    ),
    Note(
        permalink="notes/hobbies/watercolor-wet-on-wet",
        title="Watercolor Wet-on-Wet",
        tags=("hobbies", "painting"),
        intro="Sky and sea studies; controlling the flood.",
        observations=(
            (
                "fact",
                "300 gsm cold press takes a wet-on-wet wash without buckling; lighter paper needs pre-stretching.",
            ),
            (
                "learning",
                "The flood works when the paper loses its sheen but stays cool to the touch; too wet and the paint swims, too dry and it blooms.",
            ),
            (
                "metric",
                "Sky studies: twelve keepers in twenty attempts since switching to the bigger brush.",
            ),
        ),
    ),
    Note(
        permalink="notes/hobbies/scanner-dust-removal",
        title="Scanner Dust Removal Workflow",
        tags=("hobbies", "photography"),
        intro="Getting the flecks off the scans without losing the grain.",
        observations=(
            (
                "fact",
                "VueScan's infrared pass removes dust on color film without touching grain; the same pass on black-and-white eats silver.",
            ),
            (
                "learning",
                "For B&W negatives the workflow is wet-mount on the flatbed and a hand-cloned patch layer, five minutes a frame.",
            ),
            (
                "todo",
                "Batch the B&W dust work to winter evenings; it is the perfect podcast task.",
            ),
        ),
        relations=(("relates_to", "notes/hobbies/film-developing-log-2025"),),
    ),
    Note(
        permalink="notes/hobbies/vinyl-cleaning-routine",
        title="Vinyl Cleaning Routine",
        tags=("hobbies", "music", "vinyl"),
        intro="The pre-play and deep-clean loop that keeps the clicks down.",
        observations=(
            (
                "fact",
                "Carbon brush before every play; wet clean with the vacuum machine once a quarter for the heavy rotation records.",
            ),
            (
                "learning",
                "New pressings shed mold release for the first three plays; dry-brush those twice in a row.",
            ),
        ),
    ),
    Note(
        permalink="notes/hobbies/telescope-collimation",
        title="Telescope Collimation",
        tags=("hobbies", "astro"),
        intro="Keeping the Newtonian's optics aligned; the fifteen-minute ritual.",
        observations=(
            (
                "fact",
                "Collimation checks before every session: the center dot, the spider crosshairs, and the eyepiece circle must line up concentrically.",
            ),
            (
                "learning",
                "A collimation cap plus one thumbscrew at a time beats the laser kit for a first Newtonian; the laser lies if it is not centered itself.",
            ),
            (
                "todo",
                "Mark the primary's center spot with a ring reinforcement sticker; the factory dot is half gone.",
            ),
        ),
    ),
    Note(
        permalink="notes/hobbies/origami-crane-teaching",
        title="Teaching Origami to Kids",
        tags=("hobbies", "teaching"),
        intro="What works when teaching the crane to small hands.",
        observations=(
            (
                "fact",
                "Six-by-six centimeter kami is the right paper size for eight-year-olds; anything bigger folds into laps.",
            ),
            (
                "learning",
                "Teach by shadow, not by mirror: sit beside, fold in the same direction, narrate valley and mountain only.",
            ),
            (
                "fact",
                "The crane takes three sessions; the penguin takes one and buys the patience for the crane.",
            ),
        ),
    ),
]

# --------------------------------------------------------------- health (9)
NOTES += [
    Note(
        permalink="notes/health/dentist-night-guard",
        title="Night Guard Fitting",
        tags=("health", "dental"),
        intro="The grinding diagnosis and the guard that ended the jawaches.",
        observations=(
            (
                "fact",
                "Night guard fitted after the June checkup showed flattenings on both canines; wear schedule is every night, clean with cool water.",
            ),
            (
                "learning",
                "Hot water warps the guard; the cleaning tablet is weekly, the brush is daily.",
            ),
            (
                "metric",
                "Jaw pain gone within three weeks of the fitting; the morning headaches took six.",
            ),
        ),
    ),
    Note(
        permalink="notes/health/allergy-shot-schedule",
        title="Allergy Shot Schedule",
        tags=("health", "allergy"),
        intro="The immunotherapy cadence; where the calendar actually lands.",
        observations=(
            (
                "fact",
                "Build-up phase: weekly shots for twelve weeks, then maintenance every six weeks; the full course runs three years.",
            ),
            (
                "planning",
                "Book the next appointment before leaving the clinic; the six-week gap evaporates otherwise.",
            ),
            (
                "learning",
                "The arm reaction predicts the next dose; report anything over a 10 cm wheal rather than hero-ing through.",
            ),
        ),
    ),
    Note(
        permalink="notes/health/vitamin-d-dosing",
        title="Vitamin D Dosing",
        tags=("health", "supplements"),
        intro="The Nordic latitude dose; what the bloodwork said and what changed.",
        observations=(
            (
                "fact",
                "October-through-March dose is 20 micrograms daily; the summer dose is zero unless the daylight calendar says otherwise.",
            ),
            (
                "metric",
                "Bloodwork serum level rose from 38 to 71 nmol/L on the winter dose; recheck yearly with the annual panel.",
            ),
        ),
    ),
    Note(
        permalink="notes/health/eye-screen-breaks",
        title="Screen Breaks and Eye Strain",
        tags=("health", "eyes"),
        intro="The 20-20-20 rule plus the evening changes that fixed the gritty-eye evenings.",
        observations=(
            (
                "fact",
                "Every 20 minutes, look 20 feet away for 20 seconds; the timer lives as a recurring 20-minute calendar nudge on workdays.",
            ),
            (
                "learning",
                "Evening eye strain delayed sleep more than the screens' brightness did; the strain is about focus lock, not light.",
            ),
            (
                "rule",
                "No screens the last hour; reading a paper book passes the test and is the actual wind-down.",
            ),
        ),
        relations=(("relates_to", "notes/fitness/sleep-tracking-experiment"),),
    ),
    Note(
        permalink="notes/health/knee-taping-physio",
        title="Knee Taping from Physio",
        tags=("health", "physio"),
        intro="The taping method the physio demonstrated; when it helps the kneecap tracking.",
        observations=(
            (
                "fact",
                "Tape from the inside of the kneecap outward with 25 percent stretch; the physio's rule is support, not strangle.",
            ),
            (
                "learning",
                "Taping is a training aid for long runs, not a fix; the glute program is the fix and the tape just keeps the miles honest.",
            ),
        ),
        relations=(("relates_to", "notes/fitness/half-marathon-training-2025"),),
    ),
    Note(
        permalink="notes/health/flu-shot-2024",
        title="Flu Shot 2024",
        tags=("health", "vaccination"),
        intro="The autumn vaccination, logged so next year's timing repeats.",
        observations=(
            (
                "fact",
                "Got the 2024 flu shot on October 8 at the workplace clinic; arm sore for a day, no other effects.",
            ),
            (
                "learning",
                "Book the shot before the October schools' wave; the clinic calendar fills by mid-October.",
            ),
        ),
        relations=(("relates_to", "notes/health/flu-shot-2025"),),
    ),
    Note(
        permalink="notes/health/flu-shot-2025",
        title="Flu Shot 2025",
        tags=("health", "vaccination"),
        intro="This year's vaccination; the timing that worked and the appointment that almost didn't.",
        observations=(
            (
                "fact",
                "The 2025 flu shot went in on September 29, booked a week earlier than last year's scramble.",
            ),
            (
                "planning",
                "Book the flu and COVID boosters as a pair next year; two queues, one trip.",
            ),
        ),
        relations=(("relates_to", "notes/health/flu-shot-2024"),),
    ),
    Note(
        permalink="notes/health/electrolytes-long-runs",
        title="Electrolytes for Long Runs",
        tags=("health", "running"),
        intro="What goes in the bottle past the 90-minute line.",
        observations=(
            (
                "fact",
                "Runs past 90 minutes need 500-750 ml per hour with 300-600 mg sodium; below 90 minutes, water is fine.",
            ),
            (
                "learning",
                "The salt-crusted cap test is real; white streaks after a hot run mean the bottle plan failed.",
            ),
        ),
        relations=(("relates_to", "notes/fitness/half-marathon-training-2025"),),
    ),
    Note(
        permalink="notes/health/cold-plunge-trial",
        title="Cold Plunge Trial Review",
        tags=("health", "recovery"),
        intro="Six weeks of the municipal cold plunge; the honest verdict.",
        observations=(
            (
                "fact",
                "Six weeks, two sessions a week, 4C water: the mood lift is real and immediate; the recovery benefit on the legs is not measurable in my log.",
            ),
            (
                "decision",
                "Not renewing the pass; the sauna stays, the plunge goes — the cost-benefit never closed.",
            ),
        ),
    ),
]

# ------------------------------------------------------------------ meta (8)
NOTES += [
    Note(
        permalink="notes/meta/observation-taxonomy",
        title="Observation Category Taxonomy",
        tags=("meta", "note-taking"),
        intro="The closed list of observation categories and what each is for.",
        observations=(
            (
                "fact",
                "Categories in use: fact, decision, learning, preference, rule, todo, question, metric, trip, recipe, meeting, expense, planning, maintenance, risk, action, reference.",
            ),
            (
                "rule",
                "An observation without a category is a paragraph with brackets; fix the category when it happens.",
            ),
            (
                "learning",
                "The taxonomy closes so search can treat categories as facets; open lists melt into tag soup.",
            ),
        ),
        relations=(("relates_to", "notes/reading/zettelkasten-tag-taxonomy"),),
    ),
    Note(
        permalink="notes/meta/monthly-review-template",
        title="Monthly Review Template",
        tags=("meta", "retro"),
        intro="The last-Sunday-of-the-month ritual on one page.",
        observations=(
            (
                "planning",
                "Questions: what shipped, what stalled, what did I say no to, what does next month's calendar already promise.",
            ),
            (
                "fact",
                "The review takes 40 minutes when the weekly notes exist and two hours when they do not; that fact is the argument for the weekly.",
            ),
        ),
        relations=(("relates_to", "notes/meta/weekly-retro-template"),),
    ),
    Note(
        permalink="notes/meta/weekly-retro-template",
        title="Weekly Retro Template",
        tags=("meta", "retro"),
        intro="The Friday-close checklist; fifteen minutes, three questions.",
        observations=(
            (
                "planning",
                "Three questions: what moved, what leaked, what is the one thing next week is about.",
            ),
            (
                "fact",
                "Retro happens Friday 15:30 or it does not happen; the calendar entry is the system.",
            ),
        ),
        relations=(("relates_to", "notes/meta/monthly-review-template"),),
    ),
    Note(
        permalink="notes/meta/decision-journal-index",
        title="Decision Journal Index",
        tags=("meta", "retro"),
        intro="Every reversible-on-paper decision gets a row here; the index that makes hindsight honest.",
        observations=(
            (
                "fact",
                "The index logs: date, decision, expected outcome, review date; rows get revisited at the review date, not when convenient.",
            ),
            (
                "learning",
                "Half the value is writing the expected outcome at decision time; memory rewrites losses into plans otherwise.",
            ),
        ),
        relations=(("relates_to", "notes/meta/monthly-review-template"),),
    ),
    Note(
        permalink="notes/meta/someday-parking-lot",
        title="Someday Ideas Parking Lot",
        tags=("meta", "someday"),
        intro="Ideas parked, not projects; the list that keeps the projects list honest.",
        observations=(
            (
                "someday",
                "Parked: the neighborhood tool-lending app; a sourdough hydration calculator; a proper someday review ritual.",
            ),
            (
                "rule",
                "Ideas enter, ideas leave, nothing executes from here without a named next task.",
            ),
        ),
    ),
    Note(
        permalink="notes/meta/personal-okr-quarter",
        title="Personal OKRs This Quarter",
        tags=("meta", "planning"),
        intro="The quarter's three objectives, each with a number that can fail.",
        observations=(
            (
                "planning",
                "Objectives: sub-1:48 half marathon; ship the vault prototype; read four books that scare me a little.",
            ),
            (
                "fact",
                "Key results are the numbers in each objective; if the number cannot fail, it is a theme, not a key result.",
            ),
        ),
    ),
    Note(
        permalink="notes/meta/wikilink-conventions",
        title="Wikilink Conventions",
        tags=("meta", "note-taking"),
        intro="How [[links]] behave in this store; the conventions that keep the graph connected.",
        observations=(
            (
                "rule",
                "Links point at permalinks, not titles; titles move, permalinks do not.",
            ),
            (
                "fact",
                "Relation verbs in use: relates_to, follows, derived_from; three verbs cover every edge so far.",
            ),
            (
                "learning",
                "Every new note needs one outbound link minimum; orphans are found by the monthly review and adopted or deleted.",
            ),
        ),
        relations=(("relates_to", "notes/meta/observation-taxonomy"),),
    ),
    Note(
        permalink="notes/meta/note-titling-rules",
        title="Note Titling Rules",
        tags=("meta", "note-taking"),
        intro="The title conventions that keep search and permalinks stable.",
        observations=(
            (
                "rule",
                "Titles are noun phrases, no dates in brackets, no trailing periods; the year belongs in a tag or the content.",
            ),
            (
                "fact",
                "The permalink derives from the title in kebab-case; renaming a title does not rename the permalink, which is the point.",
            ),
            (
                "learning",
                "Question-shaped titles ('Why do X?') make the file list read like a quiz; answer-shaped titles find better.",
            ),
        ),
        relations=(("relates_to", "notes/meta/wikilink-conventions"),),
    ),
]
