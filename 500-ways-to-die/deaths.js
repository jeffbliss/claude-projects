// 500 deaths: 25 fates x 20 causes. Each line is <arrival code><emoji> <caption>.
// Arrival and fate codes are animated in game.js.
const FATES = {
// Squashed flat
S: `d🎹 Ordered a piano. Did not specify "delivered gently."
d🐘 Lost a staring contest with a falling elephant.
s🚌 Finally, a bus that was on time.
w🐌 Run over by a snail. Had four hours to move.
b🏀 Got dunked on. Literally.
g🍉 Watered a watermelon while standing under it.
d🗿 Easter Island sent a formal reply.
z🌕 Said "I love you to the moon." The moon came to discuss.
c🏋️ Spotted a weightlifter. The weightlifter did not spot back.
r🛗 Took the elevator from the outside.
f📚 Buried in work. Then in books. Then generally.
u🛋️ The couch wanted to sit down for once.
n🥞 Became the bottom pancake.
d🦛 It's raining hippos. Singular, but enough.
x🧇 Pressed into breakfast by a gang of waffles.
s🚜 Outstanding in his field. Briefly.
h🧳 The airline said the bag was 2 kg over.
p🐋 Asked a whale if this seat was taken.
b🎳 Volunteered as the eleventh pin.
d🚽 Killed by a throne he never sat upon.`,
// Blown to bits
X: `h🎂 Blew out the candles. The last one was a fuse.
f🧨 Caught it! Great hands. Formerly.
h📱 Battery at 1%. Then at 4,000%.
p🎁 The gift that keeps on going off.
d🥚 The egg timer ran out. So did the egg.
w🐔 The chicken crossed the road with a plan.
r🌋 Bought cheap land. Found out why.
e🌶️ "How spicy can it be?" asked his torso.
h🥤 Shook the soda. The soda shook back.
s🛒 One squeaky wheel, two hundred fireworks.
z☄️ Wished upon a star. It RSVP'd.
g🎃 The pumpkin had been holding that in since October.
b⚽ Headed the ball. Headed everywhere else too.
e🍿 Ate the unpopped kernels. They were just late.
x🐝 The bees unionized, then detonated.
h🧪 Mixed the blue one with the other blue one.
f🥫 Beans. Best before 1974.
c🪅 Mistook himself for the one holding the stick.
u🎆 Asked for a front-row seat to the fireworks.
p🧸 Teddy had seen things.`,
// Launched into space
L: `r🍾 Sat on the cork.
b🐇 Tried to pet a rabbit with strong legs and boundaries.
r⛲ Used the park fountain as a bidet.
s🐏 Bent over to tie his shoe near a ram.
h☂️ The Mary Poppins method, now with real wind.
s🏑 Mistaken for the puck.
g🌱 Stood on a very ambitious bean.
r🐳 Sunbathed on a blowhole.
c⛳ FORE! Then aft. Then up.
e🫘 Ate the beans. All of the beans.
h🧯 Pulled the pin. Forgot to let go.
z🎾 Returned to sender by a professional.
w🦘 A kangaroo offered a free kick.
r🪤 The cheese was real. So was the spring.
b🤸 Out-trampolined by a stranger.
h🎈 Declined to let go on principle.
s🐎 Stood behind a horse and told a joke.
p🚀 Leaned on the wrong button at the gift shop.
f🪃 Threw it away in 2009. It remembered.
d🥁 Did the drum roll. Got the cymbal, then the sky.`,
// Burnt to ash
A: `w🐉 The dragon only wanted to say hhhhhello.
h🔥 Dropped the hottest mixtape on his own foot.
z☀️ Skipped sunscreen. Once.
e🍕 Didn't wait for the pizza to cool.
f🍳 Made a rude joke about eggs near a pan.
p🧙 Asked a wizard for a light.
u🛸 Crop circle. Wrong side of the pen.
r👹 The floor was, in fact, lava.
e☕ "Caution: hot" was more of a biography.
h🕯️ Scented candle. Scent: him.
c🏮 Swung into festival season.
n🌠 A meteor shower, and him without a towel.
s🚒 Hit by irony at 60 mph. Then it caught fire.
p🔎 An enormous child found a magnifying glass.
h💻 Opened a forty-second browser tab.
x🦋 Social butterflies. Extremely hot gossip.
g🍞 Set the toaster to "11".
d🌞 The sun came down for a chat.
w🐥 Hatched at 6,000 degrees. Such a cute little guy.
e🍜 Slurped directly from the volcano bowl.`,
// Dragged or carried away
D: `u🦅 Wore a hat shaped like a fish.
s🐕 Held the leash. The dog saw a squirrel in Portugal.
w🦀 Crabs came. He now attends their meetings.
f🎣 Took the bait. It was a really nice sandwich.
x🐜 Refused to share the picnic.
s🚂 Got his scarf caught in the 4:15.
u👽 Abducted. The aliens gave him two stars.
h🪁 The kite was flying him the whole time.
w🦢 The swan does not accept apologies.
s🐂 Waved a red towel to dry it.
b🦖 Fetch is different with a T. rex.
u🦇 Told a bat he was "more of a night person."
c🦧 Swept off his feet by a stranger with long arms.
s🛷 Forgot which way downhill was. The sled did not.
w🧟 Agreed to a group hike with zombies.
p👻 Ghosted. In person.
s🦌 On the naughty list. Reindeer handle collections.
u🚁 Grabbed the ladder to be helpful.
w🐧 The penguins had room for one more. Not two.
f🛹 The skateboard is leaving. He's coming with it.`,
// Swallowed whole
E: `r🦈 Paddling pool. Eight inches deep. Still a shark.
w🐸 Mistook the frog for a prince and vice versa.
p🌻 "Smell me," said the flower.
s🐊 It was not a log. It was never a log.
g🐟 Won a goldfish at the fair. It won him back.
h📖 Got absorbed in a good book.
w🐍 Hugged. Then promoted to lunch.
p🗑️ Took out the trash. The trash returned the favor.
r🕳️ Read the sign after the hole.
d🐙 The octopus ordered by pointing. Eight times.
z👄 The kiss of death had teeth.
b😺 Curiosity fed the cat.
w🦆 Stopped giving the ducks bread.
s👾 Wandered into a maze. Smelled like dots.
h🥪 The sandwich went first.
g🐡 Told the pufferfish to grow up.
u🦑 A squid with a drone license. That's all we know.
p📬 Reached in for his mail. The mail reached out.
w🐻 Brought honey to a bear fight.
z🐹 Hamster ate him. Kept half for later.`,
// Keels over stiff
F: `p🧾 Looked at the total.
h🥛 Smelled the milk to check. It checked.
w🧦 One sock came back from the dryer. Alone. Changed.
p📞 It was a phone call. Not a text. A call.
e🥦 One vegetable. The shock was enormous.
w🦨 The skunk asked if he smelled that.
p🕷️ Small spider said "hi."
h🧀 Aged 40 years. So did he, instantly.
z🤡 The clown just wanted directions.
d🍎 Discovered gravity. Published posthumously.
f🥖 Assassinated by a stale baguette.
p🐐 Startled a fainting goat. It was contagious.
h🪞 Saw his haircut from behind.
c🥊 Shadowboxed. Lost on points.
s🐢 Lost a race. Died of embarrassment.
p⏰ Monday.
w👵 Grandma pinched his cheek. Critical hit.
e🥕 Told the carrot was "nature's candy."
f🥿 Mom's slipper. Range: unlimited.
h📋 Read the terms and conditions. All of them.`,
// Electrocuted
Z: `u⛈️ Said "at least it isn't raining."
r🐠 Hugged an eel. It hugged at 600 volts.
h🔌 Plugged himself in to save energy.
p🤖 High-fived a robot in socks.
h🎸 One power chord. All of the power.
c💡 Had a bright idea. Fatally bright.
w🐑 Rubbed a wool sheep on a carpet. Science!
h🍴 Tried to eat toast at the source.
d⚡ Zeus was aiming for the guy next to him.
z🔋 Licked it to see if it was dead. One of them was.
p🎰 Jackpot! Wait, no. Faulty wiring.
e🍋 Made a lemon battery. Ate the lemon battery.
h🎤 Karaoke in the bathtub. The crowd was shocked.
f🪩 Disco isn't dead. Let's compare.
x🎄 Untangled the lights. The lights untangled him.
s🚊 Third rail's the charm.
p🧲 Two magnets, a fridge, and overconfidence.
h🎮 Pressed all the buttons at once.
u🌩️ Shook his fist at a cloud. It had fists too.
b🛵 Jump-started a scooter. With his tongue.`,
// Inflated and popped
B: `h🚲 The bike pump was in the wrong end of the argument.
e🫧 Swallowed gum. Chewed on the consequences.
p🦔 Hugged a hedgehog after a big lunch.
e🍬 Violet would have warned him.
h🎺 Inhaled when he should have exhaled.
e🧁 "Just one more cupcake," said the balloon.
x🐝 Complimented the wrong hive.
f📌 Full of himself. Pin available.
e🍚 Ate uncooked rice, then had a big glass of water.
p🌵 Leaned casually on a cactus.
s🤿 Came up too fast. From the couch.
e🥒 A pickle with unresolved gas.
h🎐 Held his breath until he got his way.
w🦃 Stuffed at Thanksgiving. By the turkey.
d🧷 Clown college, final exam.
e🍺 Root beer float. Emphasis on float.
c🦟 A mosquito put some back.
p🥜 Allergic to peanuts, irony and pins.
z🏈 Asked the football how it was feeling. Deflated? No.
e🥟 Dumpling number ninety-one.`,
// Melted
M: `z🌞 Made of ink. Forgot.
h🫖 Tea for two. Boiling for one.
p🥵 Wore a parka to the sauna to look tough.
e🧄 Kissed a vampire after garlic bread. She was fine.
w👶 The baby smiled at him. Heart melted. Rest followed.
d🧼 Bath bomb. Heavy on the bomb.
f🧃 The juice box read "acid" in tiny letters.
n🌧️ Turns out he was the wicked witch.
h🍦 Dared an ice cream to melt first.
r♨️ Rated the hot spring five stars, one at a time.
p💘 Cupid's arrow was dipped in solvent.
g🍄 Licked it for science. Science declined comment.
u🌈 Slid down a rainbow. Dissolved in the pot.
w🐶 Puppy eyes. Full power. No survivors.
e🫕 Double-dipped. The fondue has rules.
s🧽 Wiped out by a sponge with a work ethic.
h🧴 It was not moisturizer.
c🫠 Someone made eye contact on the bus.
b🥎 The slime ball came home.
p🎻 A very sad song about a very wet man.`,
// Frozen and shattered
I: `h🧊 Asked for "extra ice."
w⛄ The snowman wanted his scarf back.
e🍧 Brain freeze. Then neck freeze. Then the lot.
p🥶 Told a joke. The room went cold.
n❄️ Every snowflake is unique. These ones were mean.
w🐧 A penguin gave him the cold shoulder.
f🏒 Iced. As per the hockey.
h🍨 Ate the display model.
u🌨️ Personal weather. Terrible personality.
s🚚 Napped in the peas.
p🧝 "Let it go," said the elf. He did not.
c🔔 The tongue. The pole. The bell.
d🐻‍❄️ A polar bear, air-dropped by mistake.
z🌬️ Winter blew him a kiss.
r🐟 Ice fishing, but the fish had the drill.
h🥃 On the rocks. Then in them.
g🏔️ The mountain came to him, with weather.
w👩‍🔬 Cryogenics: buy one, thaw none.
b🥏 Caught the frisbee with a frozen smile.
p🗽 Kept perfectly still for the tourists.`,
// Sliced in half
K: `f💿 His own debut album. It was cutting edge.
h📄 Paper cut. A bad one.
c🪓 The pendulum was a clock. Just a very serious clock.
w🦞 Shook hands with a lobster.
f🍕 Someone wanted the eight-slice.
p✂️ Ran near scissors. They ran faster.
s🏄 Surfer coming through. Through.
u🪚 The magician was new. The box was optional.
b🥷 Didn't see the ninja. That's how you know.
h💳 The card was declined. So was his torso.
d🪟 Walked into a window. From underneath.
z🦷 The tooth fairy found out about the IOU.
p💔 She said "let's split."
f👒 Oddjob's cousin does weddings.
s⛸️ Lay down on the rink to look at the stars.
h🧅 The onion cut him. Then it cried.
w🦩 One leg, two knives, no warning.
c🪒 Asked for just a little off the top.
x🍃 The autumn leaves were sharpened.
s🚪 Caught between two automatic doors with egos.`,
// Head comes off
H: `h🤧 Sneezed with his eyes open.
f🏐 Great serve. Wrong ball.
p🥳 Party popper. It popped the party.
c⚾ Home run! He is no longer home.
w👰 Lost his head over a girl. Found it by the buffet.
p🧢 Took his hat off politely. Didn't stop there.
s🐐 Butted into the conversation.
d🥥 Coconut wanted a promotion to head.
h🎧 The bass dropped. So did everything above the neck.
b🐵 The monkey needed a bowling ball.
z👑 Uneasy lies the head. Then it rolls.
e🍭 Bit the lollipop. The lollipop bit first.
p💇 "Shorter," he told the barber. "Shorter."
r🌷 The tulip grew right where the neck was.
f🥧 Pie in the face. Aluminum. Terminal velocity.
u🧞 Wished to be "head and shoulders above the rest."
h🤯 Learned how magnets work.
g🎏 Turned to look at himself. Kept turning.
w🦉 Tried an owl's neck trick.
s🏇 The horseman was only borrowing it.`,
// Spun into the ground
T: `u🌪️ Took a spin class taught by weather.
h🪀 Walked the dog. Around the world. Into the earth.
p💃 Never tango above your pay grade.
c🎡 The Ferris wheel wasn't bolted.
r🔩 Righty tighty.
b🐿️ Two squirrels thought he was a tree with nuts.
h🌀 Watched the washing machine from the inside.
s🛼 New roller skates. No brakes. Many rotations.
p🎠 Reached for the brass ring. It was load-bearing.
w🩰 Eighty-one pirouettes. Drilled for oil.
f🧶 A cat unravelled him.
z🍝 Twirled on a fork the size of a bus.
d🚁 The propeller hat was not a toy.
h🎏 Fly fishing. Mostly flying.
x🐦 Said "tweet" to the wrong flock.
e🍩 A dizzying amount of donut.
p🧭 True north was down.
c🥨 Yoga instructor said "now, the pretzel."
g🌽 Corn maze. Corkscrew exit.
s🐈 Chased his tail. Didn't have one. Kept going.`,
// Sinks into the earth
U: `r🏜️ Quicksand: slow, but it finishes the job.
h🏅 Won so many medals he sank.
p😬 Called his teacher "Mom."
g🪨 Pet rock hit puberty.
r🐹 Moles repossessed the ground.
h⚓ Asked for something to hold on to.
w🧑‍🌾 Planted. Come back in spring.
e🍔 Triple burger, zero structural engineering.
d🔨 Turned out he was the nail.
p📉 His investments, but physical.
r👋 A hand came up. He shook it. Manners.
x🐀 The rats dug him a surprise party.
h🧱 Lego. Barefoot. The ground took pity.
c🪝 Hooked on a downward trend.
w👷 "Don't step in the wet cem—"
n🪙 Made it rain. In quarters.
h🎒 Carried everyone's emotional baggage.
p🎤 Bombed at open mic. Requested burial.
r🐛 The worms had been taking notes.
b🦣 The mammoth sat down beside him. Seesaw.`,
// Soul resigns
G: `p📧 "Per my last email."
h🧮 Did his own taxes.
w👔 Meeting that could have been a coffin.
z📺 Autoplay reached season nineteen.
p📎 "It looks like you're trying to live."
h🪑 Assembled a wardrobe. Three screws left over. And a soul.
s🚕 The meter was still running.
w👼 The angel had a quota.
d📦 Unboxing video. He was in the box.
p🧑‍⚕️ "Hmm," said the doctor. Just "hmm."
h🎫 Took a number. It was 4,000,000.
e🥗 Dressing on the side. Hope on the side.
u📡 Lost connection to the living.
p🅿️ Parallel parked in front of a café.
h🎨 Paint fumes. A masterpiece. A departure.
c🕰️ Time flew. Soul caught a lift.
g🪴 The houseplant outlived him out of spite.
w🧛 "Do you have a moment to talk about necks?"
f🎓 Received his diploma and his loan statement.
p🗣️ Someone began "so I had this dream."`,
// Collapses into bones
W: `h🫨 Turned the massage chair to "geological."
p🩻 Skeleton filed for independence.
w🐩 The dog has always wanted these bones.
b🎷 Jazz removed his structure.
d🍮 Gelatin transplant. Rejected.
h🔔 Stood inside the bell for the acoustics.
x🐁 The mice took only the load-bearing parts.
r🚇 The subway passed underneath. Vigorously.
p🧘 Achieved total relaxation. Total.
s🚧 The jackhammer had a crush on him.
e🥛 Skipped milk. Skeleton skipped town.
w🦴 A bigger bone came looking for its kids.
h🪘 Played himself like a xylophone.
c🏗️ Demolished to make room for condos.
z😱 Jump scare. Everything jumped.
f🍌 Slipped on the peel, tidily.
u🔊 Asked the DJ to turn it up.
p🧩 Turns out he came in 206 pieces.
b🪇 Shaken, not stirred.
g💀 His skeleton outgrew him.`,
// Folded into a paper plane
C: `p📝 He was only a rough draft.
h🗺️ Tried to refold a map.
f🗞️ Yesterday's news.
w👩‍🏫 Caught passing notes. Became one.
z🖐️ The artist changed his mind.
d📐 Origami accident. Beautiful, though.
s🖨️ Paper jam. He was the paper.
x🕊️ Cranes accepted him as one of their own.
p🗳️ Folded under pressure. Twice, then diagonally.
h♠️ Folded with a royal flush.
c🧺 Laundry day got ambitious.
u✈️ Applied to be a pilot. Overqualified as plane.
g🏢 Lived in a very small apartment.
r📠 Someone faxed him to Denver.
e🌮 Became what he ate: folded.
w🦊 The origami fox needed a friend.
p🎭 The critics tore him up, then recycled.
b🪗 Hugged by an accordion.
h💌 Mailed himself to his crush. Wrong stamp.
f📏 Measured up. Was found foldable.`,
// Glitches out of existence
V: `p🖥️ Have you tried turning him off and on again?
h🕹️ Out of lives. Out of coins.
z🖱️ Right-click. Delete. Are you sure? Yes.
w🐞 It's not a bug, it's a— it was a bug.
u🛰️ GPS said "recalculating" and he did.
d💾 Saved over by someone's homework.
h🥽 Took off the VR headset. There was another one.
p🔒 Failed the captcha. Was the robot.
x🧬 Update 2.0 dropped support for legs.
s🏁 Speedrunner clipped right through him.
r🚷 Walked out of bounds.
c🎞️ His scene was cut.
g⏳ Loading… loading… unloaded.
p🍪 Rejected all cookies. Including essential ones.
h🔋 Low power mode disabled the man.
f📀 Scratched at the best bit bit bit bit.
w🕵️ Read his own file. It was redacted.
z📸 Forgot to say cheese. Got cropped.
e💊 Took the red one, the blue one and the beta.
b🔴 The simulation needed the RAM.`,
// Shrinks to nothing
Y: `h🧥 Tumble dry low. TUMBLE DRY LOW.
p🤏 Asked his ex for a quick review.
e🍰 The cake said EAT ME. The cake was a jerk.
z🔬 Got a little too into microbiology.
w👨‍👦 "I'm not angry, just disappointed."
h🔭 Looked through the wrong end.
d🌧️ Dry clean only.
u🌌 Contemplated the size of the universe.
p💸 Inflation hit everything except him.
f🫐 Beaten up by a blueberry. Dwindled.
s🏎️ Drove off into the distance without a car.
c🧿 The hypnotist said "you're feeling very small."
h🩳 Skinny jeans. They won.
g🧅 Peeled back his layers. That was all of him.
x🦠 Picked on someone his own size, eventually.
p🧑‍⚖️ The judge reduced his sentence. And him.
e🧂 Turns out he was part slug.
r🐜 The ants said "we could use a small guy."
w💅 "Oh honey. No."
b🎲 Rolled a one on Existing.`,
// Rolled up
R: `s🧻 Went out with the bathroom roll.
h🍣 Chef's special. Very special. Very chef.
p🧞‍♂️ The magic carpet wanted a passenger inside.
w🪲 The dung beetle has standards. He met them.
z🌯 Extra guac was extra. So was he.
d🥐 Croissant with a grudge.
s🚲 Caught in the spokes. Went the distance.
b🐼 Panda roll. Group activity.
g🥬 Wrapped up in his salad.
h📜 Read an ancient scroll. Was the sequel.
c🧵 Hemmed. Thoroughly.
f🥏 Ultimate frisbee. Ultimate for him, anyway.
u🍂 Raked, rolled, forgotten.
r🌊 Hung ten. Then hung out to dry.
w🕸️ Spider said "you look cold."
p🎬 That's a wrap!
e🍥 Ate one cinnamon roll too many. Joined them.
x🐈‍⬛ Forty kittens, one ball of man.
s🛞 The tire was tired. He took over.
h⛺ The tent folded first try. With him in it.`,
// Turned to stone and crumbled
P: `p🐍 Complimented Medusa's hair. To her face.
w🐓 Out-stared by a cockatrice.
h🏺 Broke the vase. The vase had insurance.
d🧌 Didn't pay the bridge troll.
z👁️ Met the eye. The eye was not a people person.
p🪦 Read his own name and overcommitted.
e🥯 Tuesday's bagel. Last Tuesday's.
c⛏️ A dwarf struck gold. Near enough.
u🌘 Gargoyle night shift. Clocked out at dawn.
g🏛️ Waited for a reply so long he became historic.
b🕊️ Pigeons decided he was a statue. He conformed.
f🍪 Grandma's rock cakes. Not a nickname.
h🗡️ Pulled the sword. The stone wanted a replacement.
w🧜 The mermaid was more into sculpture.
r🦕 Fossilized during a long voicemail.
p🧑‍🎨 Held the pose. "One more minute," 1642.
s🧹 The museum janitor dusts hard.
x🐚 Became a reef. Rent was reasonable.
e🧋 Tapioca pearls set like concrete.
d🏰 Asked for a castle. Got it in installments.`,
// Dances himself to death
J: `p🪩 Couldn't stop. Wouldn't stop. Stopped.
h🎶 The song was stuck in his head. And knees.
w🕺 Dance battle. No survivors. Great footwork.
e🫛 A Mexican jumping bean with an agenda.
x🦗 The crickets had a set list.
r🐜 Fire ants in the pants. A classic.
z📼 Eighties workout tape. No rewind.
u🎵 Ice cream truck jingle. Hour nine.
b🐒 The monkey took over the organ. And the man.
c🎻 Fiddled with the devil. Devil had an encore.
h☎️ His ringtone slapped.
s🦀 Crab rave. Entry was free. Exit was not.
p🐍 The snake charmer missed.
d🥁 Beat dropped directly onto him.
w👯 "One more song," they said, for 11 days.
f🪕 Bluegrass at unsafe speeds.
g🌺 Hula'd until his hips filed a complaint.
e🍯 Sugar rush. Sugar crash. Sugar funeral.
h🩴 Hot sand. Two miles to the towel.
p🐔 It was his turn to lead the Chicken Dance.`,
// Buried head-first
N: `b🏊 Dove into the shallow end. Of a parking lot.
p🦤 The dodo gave survival advice.
u🪂 The backpack was a backpack.
c🎪 The other trapeze artist called in sick.
s🛴 Found the one pebble in the city.
d🪣 Bucket list. Item one: bucket.
w🐦 Took ostrich lessons from a pigeon.
r🥕 A giant rabbit replanted him.
f🏹 Archery practice. He was the arrow.
h🎢 Raised both hands. And the safety bar.
z🏂 Snowboarded beautifully, until snow ended.
s🐖 The truffle pig needed an assistant.
b🐬 Dolphins play rough.
p🙃 Did a handstand to impress nobody.
h🪜 Walked under it, then over it, then off it.
u🧚 The fairy ran out of dust at 900 feet.
c🐵 Swung vine to vine to no vine.
g🌳 Climbed a sapling. Patiently. It noticed.
s🏍️ Cleared nineteen buses. There were twenty.
d💎 A diamond in the rough. Him, in the rougher.`,
// Sucked in and spaghettified
O: `g⚫ Divided by zero.
p🌀 The hypnotist left the vortex running.
z🧿 Stared into the void. It blinked.
h🍝 Ordered spaghetti. Became spaghetti.
u🌑 New moon. Strong pull. Needy.
r🚿 Down the drain, feet first.
w🐘 An elephant sneezed. Inwards.
p🚽 Airplane toilet. Flushed while seated.
s🧹 The vacuum had no "low" setting.
d📯 Someone played the tuba backwards.
h🎩 Reached in for the rabbit. The rabbit pulled.
c🔮 Saw his future. It was nearby and small.
x✨ Stardust reclaimed its property.
g🌻 Black hole sunflower.
z📷 Portrait mode. Permanently.
p🪆 Room for one more inside. There always is.
e🧋 The straw worked both ways.
u🛸 Tractor beam set to "smoothie."
b🔵 Portal to Tuesday. Only his ankles arrived.
w🫎 The moose inhaled. That was the whole event.`
};
