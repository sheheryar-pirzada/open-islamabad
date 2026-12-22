/**
 * What people around Islamabad might say when you stop to talk. Facts are spoken the way
 * someone on a pavement would say them, mixed with ordinary chatter.
 */

export type Who =
  | 'anyone'
  | 'taxi'
  | 'metro'
  | 'student'
  | 'office'
  | 'shop'
  | 'chai'
  | 'hiker'
  | 'uncle'
  | 'auntie'
  | 'kid'
  | 'driver'
  | 'visitor'

export type Topic =
  | 'greeting'
  | 'islamabad'
  | 'sectors'
  | 'mosque'
  | 'hills'
  | 'monument'
  | 'saidpur'
  | 'lake'
  | 'city'
  | 'metro'
  | 'pindi'
  | 'weather'
  | 'pakistan'
  | 'food'
  | 'cricket'
  | 'student'
  | 'life'
  | 'directions'

export interface Line {
  say: string
  who: Who
  topic: Topic
  /** A landmark or area this line belongs near, if it has one. */
  place?: string
}

const line = (who: Who, topic: Topic, say: string, place?: string): Line =>
  place ? { say, who, topic, place } : { say, who, topic }

/** What to call the person speaking. */
export const SPEAKERS: Record<Who, string> = {
  anyone: 'Someone',
  taxi: 'A taxi driver',
  metro: 'Someone at the metro',
  student: 'A student',
  office: 'Someone from an office',
  shop: 'A shopkeeper',
  chai: 'The chai wallah',
  hiker: 'A hiker',
  uncle: 'An uncle',
  auntie: 'An auntie',
  kid: 'A kid',
  driver: 'A driver',
  visitor: 'A visitor',
}

/** Casual talk and facts, grouped by who is speaking. */
export const TALK: Record<Who, readonly Line[]> = {
  anyone: [
    line('anyone', 'greeting', 'Assalam o alaikum. Lost, or just walking?'),
    line('anyone', 'greeting', 'Haan ji, kya haal hai? Need a direction?'),
    line('anyone', 'greeting', 'You look new. First time in Isloo?'),
    line('anyone', 'greeting', 'Theek ho? City treating you alright?'),
    line('anyone', 'greeting', 'Arre, you stopped. Most people just rush past.'),
    line('anyone', 'islamabad', 'Islamabad means City of Islam. Abad is just the old word for a settled place.'),
    line('anyone', 'islamabad', 'People call it Isloo. Or the Green City, if they are feeling poetic.'),
    line('anyone', 'islamabad', 'This whole city was planned. Karachi was the first capital, then Rawalpindi sat in for a bit, then they built this.'),
    line('anyone', 'islamabad', 'The name was approved in 1960. They inaugurated the city on 14 August 1967, Independence Day, obviously.'),
    line('anyone', 'islamabad', 'A Greek architect, Doxiadis, drew the master plan. That is why everything is sectors and straight roads.'),
    line('anyone', 'islamabad', 'Islamabad sits on the Pothohar Plateau, right at the foot of the Margallas. Hills on one side, Pindi on the other.'),
    line('anyone', 'islamabad', 'The city phone code is 051. Pindi is 051 as well, twin cities, same code, different mood.'),
    line('anyone', 'islamabad', 'Islamabad Capital Territory is federal. Pindi is Punjab. You cross an invisible line and the vibe changes.'),
    line('anyone', 'islamabad', 'Saidpur was already a village when this city was still a drawing on paper.'),
    line('anyone', 'islamabad', 'Stone Age tools have turned up on this plateau, along the Soan. People were here long before the sectors.'),
    line('anyone', 'sectors', 'Addresses here are letters and numbers. F-7, G-9, that sort of thing. Once you get it, you never get lost. Mostly.'),
    line('anyone', 'sectors', 'Each sector is about two kilometres by two. Little square, market in the middle, houses around it.'),
    line('anyone', 'sectors', 'The market in the middle is the markaz. Need milk, a tailor, or chai? Markaz.'),
    line('anyone', 'sectors', 'F and G are the older, greener sectors. Further out the numbers climb and the city gets newer.'),
    line('anyone', 'sectors', 'F-9 is basically all park. Fatima Jinnah Park. Whole sector, just trees and walking tracks.'),
    line('anyone', 'sectors', 'H sectors are full of universities and hospitals. I sectors go industrial, except I-8, which is proper houses.'),
    line('anyone', 'sectors', 'E sectors have a lot of diplomats and foreigners. Quiet roads, big walls, very tidy.'),
    line('anyone', 'mosque', 'That tent shape is Faisal Mosque. No dome on purpose. Turkish architect, Vedat Dalokay, won the design in 1969.', 'Faisal Mosque'),
    line('anyone', 'mosque', 'They finished Faisal Mosque in 1986. Named after King Faisal of Saudi Arabia, who backed the building.', 'Faisal Mosque'),
    line('anyone', 'mosque', 'It sits right under the Margallas. On a clear evening the hills and the minarets look like they were planned together.', 'Faisal Mosque'),
    line('anyone', 'mosque', 'Friday here is serious. The courtyard fills, shoes in a pile, everyone moving the same way.', 'Faisal Mosque'),
    line('anyone', 'mosque', 'People say it can hold something like seventy thousand for prayer. You feel that number when it is full.', 'Faisal Mosque'),
    line('anyone', 'hills', 'Those hills are the Margallas. National park. Trails start almost from the city roads.', 'Daman-e-Koh'),
    line('anyone', 'hills', 'Daman-e-Koh is the easy viewpoint. Drive up, get out, and the whole grid of Islamabad is sitting there.', 'Daman-e-Koh'),
    line('anyone', 'hills', 'Trail 3 is the famous one. Starts near F-6, goes up hard, and your legs will file a complaint.', 'Daman-e-Koh'),
    line('anyone', 'hills', 'Trail 5 is longer and a bit kinder. Trail 6 is the quiet one, behind the mosque.', 'Faisal Mosque'),
    line('anyone', 'hills', 'Watch your snacks on the trails. The monkeys have no shame and excellent timing.', 'Daman-e-Koh'),
    line('anyone', 'hills', 'Pir Sohawa is further up the ridge. Cooler air, bigger view, and people go up just to breathe.', 'Daman-e-Koh'),
    line('anyone', 'hills', 'Margallas are the foothills of the Himalayas. You can be in an office at nine and on a trail by ten.'),
    line('anyone', 'monument', 'Those petals are the Pakistan Monument. From the air it reads as a star and crescent, like the flag.', 'Pakistan Monument'),
    line('anyone', 'monument', 'It opened in 2007, up on Shakarparian. Arif Masoud designed it. Looks like a flower that decided to be serious.', 'Pakistan Monument'),
    line('anyone', 'monument', 'Four big petals, three smaller ones. People say provinces and territories. Either way, it is about standing together.', 'Pakistan Monument'),
    line('anyone', 'monument', 'Lok Virsa is right next door. Folk clothes, instruments, crafts, the whole country in one museum.', 'Pakistan Monument'),
    line('anyone', 'saidpur', 'Saidpur is older than Islamabad by centuries. Village lanes, courtyards, and dinner with a hill view.', 'Saidpur Village'),
    line('anyone', 'saidpur', 'There is a little temple still kept in Saidpur. The village has Hindu, Sikh, and Muslim layers if you look.', 'Saidpur Village'),
    line('anyone', 'lake', 'Rawal Lake is the city’s water, held back by Rawal Dam on the Kurang. Evenings there are properly calm.', 'Rawal Lake'),
    line('anyone', 'lake', 'Lake View Park is the easy Rawal outing. Families, corn, photos, and someone always feeding the ducks.', 'Rawal Lake'),
    line('anyone', 'city', 'Blue Area is the commercial strip. Offices, banks, glass, and everyone late for something.', 'Blue Area'),
    line('anyone', 'city', 'Centaurus is the mall with the three towers poking through the wavy roof. Hard to miss from half the city.', 'The Centaurus'),
    line('anyone', 'city', 'Constitution Avenue is where the big government buildings sit. Wide road, serious faces, lots of trees.', 'Constitution Avenue'),
    line('anyone', 'city', 'Zero Point is the knot where the big roads meet. If someone says meet at Zero Point, they mean the middle of everything.'),
    line('anyone', 'city', 'Shakarparian is the ridge with parks and views. Good for a walk when you are done with traffic.'),
    line('anyone', 'city', 'Quaid-e-Azam University is up towards the hills. Campus feels more like a forest with lectures in it.'),
    line('anyone', 'city', 'NUST is out in H-12. Students, labs, and a lot of people carrying laptops like they are late for a viva.'),
    line('anyone', 'city', 'The new airport opened in 2018, out towards Fateh Jang side. Big, shiny, and a proper drive from the sectors.'),
    line('anyone', 'city', 'Shah Allah Ditta caves are on the edge of the city. Old Buddhist traces, banyans, very different from Blue Area.'),
    line('anyone', 'city', 'Golra Sharif has the shrine of Pir Meher Ali Shah. Quiet, old, and a reminder this land had a life before the grid.'),
    line('anyone', 'metro', 'The Metrobus Red Line started in 2015. Pak Secretariat to Saddar, straight through the twin cities.'),
    line('anyone', 'metro', 'Those long buses have their own lanes. When the road is jammed, the metro just slides past. Beautiful.'),
    line('anyone', 'pindi', 'Islamabad and Rawalpindi are twin cities. Offices and ministries here, bazaars and old streets in Pindi.'),
    line('anyone', 'pindi', 'Pindi is older, louder, and better at street food. Isloo is greener and better at parking. Choose your fighter.'),
    line('anyone', 'pindi', 'Saddar in Pindi is the classic outing. Raja Bazaar if you want the full old-city maze.'),
    line('anyone', 'weather', 'Spring here is jacaranda season. Purple flowers on the roads, and everyone suddenly becomes a photographer.'),
    line('anyone', 'weather', 'June is the hot one. After that the monsoon arrives and the city smells like wet earth and pakoras.'),
    line('anyone', 'weather', 'Winter mornings get proper fog. You cannot see the hills, then by afternoon the sun comes out like nothing happened.'),
    line('anyone', 'weather', 'Murree is the nearby hill station. When Islamabad is sticky, people pile into cars and go up for cold air.'),
    line('anyone', 'weather', 'Five seasons, they say. Winter, spring, summer, monsoon, autumn. The weather here likes a costume change.'),
    line('anyone', 'pakistan', 'Pakistan became independent on 14 August 1947. Flags go up, songs come on, and every roof has a story.'),
    line('anyone', 'pakistan', 'Urdu is the national language. English is official too. On the street you will hear Punjabi, Pashto, Hindko, all of it.'),
    line('anyone', 'pakistan', 'There are four provinces: Punjab, Sindh, Khyber Pakhtunkhwa, and Balochistan. Then the territories up north and Kashmir.'),
    line('anyone', 'pakistan', 'K2 is in Pakistan, on the China border. Second highest mountain in the world, and a much harder climb than Everest, people say.'),
    line('anyone', 'pakistan', 'Five of the world’s fourteen peaks over eight thousand metres are in Pakistan. The north is basically a wall of giants.'),
    line('anyone', 'pakistan', 'The Karakoram Highway goes up to Khunjerab Pass, around 4,700 metres. Highest paved border crossing, China on the other side.'),
    line('anyone', 'pakistan', 'The Indus runs the length of the country to the Arabian Sea. One of the oldest city cultures grew up along that river.'),
    line('anyone', 'pakistan', 'Mohenjo-daro and Harappa had planned streets and drains thousands of years ago. We were doing town planning early.'),
    line('anyone', 'pakistan', 'Taxila is just down the road from here. Ancient university town, Buddhist ruins, UNESCO site. Half day, easy.'),
    line('anyone', 'pakistan', 'Lahore has the Badshahi Mosque, the Fort, and food that starts arguments. Karachi has the sea and never really sleeps.'),
    line('anyone', 'pakistan', 'The national animal is the markhor, that wild goat with the screw horns. Lives up in the northern mountains.'),
    line('anyone', 'pakistan', 'National flower is jasmine, chambeli. You smell it in gardens on warm nights.'),
    line('anyone', 'pakistan', 'Hockey is the national sport. Cricket is the one that stops the whole country when a match is on.'),
    line('anyone', 'pakistan', 'Mango is the national fruit. Come summer, every conversation somehow becomes Chaunsa versus Sindhri.'),
    line('anyone', 'pakistan', 'Deodar is the national tree. Chukar, the chakor partridge, is the national bird.'),
    line('anyone', 'pakistan', 'The motto is Faith, Unity, Discipline. Iman, Ittehad, Nazm. You see it on school walls everywhere.'),
    line('anyone', 'pakistan', 'Hunza, Skardu, Fairy Meadows, Naran. People from the cities talk about the north like it is another planet. In a good way.'),
    line('anyone', 'pakistan', 'Truck art is a whole Pakistani thing. Flowers, poetry, peacocks, the driver’s name in lights. Moving galleries.'),
    line('anyone', 'pakistan', 'Sialkot makes a huge share of the world’s footballs and sports gear. Small city, very busy hands.'),
    line('anyone', 'food', 'Chai is not a drink here, it is a meeting. Doodh patti, karak, one more cup, then we talk.'),
    line('anyone', 'food', 'If someone offers you chai, the correct answer is yes. The second cup is also yes.'),
    line('anyone', 'food', 'Nihari for breakfast is a Pindi-Islamabad classic. Slow cooked, heavy, and you will need a nap after.'),
    line('anyone', 'food', 'Sajji, chapli kebab, biryani, haleem in season. This country does not believe in a small plate.'),
    line('anyone', 'cricket', 'Pakistan won the Cricket World Cup in 1992. Imran Khan lifting the cup is still a core memory for a lot of uncles.'),
    line('anyone', 'cricket', 'We won the T20 World Cup in 2009, and the Champions Trophy in 2017. Ask any chai stall, they will give you the full scorecard.'),
    line('anyone', 'cricket', 'Street cricket rules are simple. Tennis ball, one tip one hand, and the kid who owns the bat is captain.'),
    line('anyone', 'life', 'Islamabad is quieter than Lahore or Karachi. People still complain it is too busy. That is just how cities work.'),
    line('anyone', 'life', 'Load-shedding stories are a national sport of their own. Everyone has a generator opinion.'),
    line('anyone', 'life', 'Wedding season means dhol, late nights, and traffic that makes no sense until you see the baraat.'),
    line('anyone', 'life', 'Eid here is new clothes, sheer khurma, and visiting so many houses you lose count of the sewaiyan.'),
    line('anyone', 'directions', 'Seedha jao, then left at the markaz. You will see it. Everything here is seedha until it is not.'),
    line('anyone', 'directions', 'If you are going hills side, keep the Margallas in front of you. If the hills are behind you, you are heading Pindi way.'),
    line('anyone', 'directions', 'Blue Area is that way, mosque is the other way. The hills are the compass, honestly.'),
  ],

  taxi: [
    line('taxi', 'life', 'Petrol again, bhai. Every week the pump has a new mood and my tank has the same size.'),
    line('taxi', 'life', 'I fill up and the meter starts crying. Fare stays the same, petrol does not. You tell me the maths.'),
    line('taxi', 'life', 'People say take the metro. Metro does not pick you up from your gate at midnight, na?'),
    line('taxi', 'life', 'CNG, petrol, hybrid, I have tried the whole circus. Pump price still wins every argument.'),
    line('taxi', 'life', 'Half my day is Faizabad. Other half is waiting for someone who said two minutes.'),
    line('taxi', 'life', 'AC is extra in this heat. Not me being greedy. The compressor drinks petrol like chai.'),
    line('taxi', 'life', 'Meter se chalenge, but traffic is not on the meter. Standing still still burns fuel.'),
    line('taxi', 'life', 'Airport run used to be a good fare. Now petrol eats the profit before I even hit the motorway.'),
    line('taxi', 'pindi', 'Pindi side is always jammed. Saddar, Committee Chowk, pick a fight with any of them.'),
    line('taxi', 'city', 'Blue Area at five is a parking lot with horns. I take the service road and pray.'),
    line('taxi', 'city', 'You want F-7 markaz? Easy. You want a house number inside F-7? Now we are on an adventure.'),
    line('taxi', 'hills', 'Daman-e-Koh road at sunset is beautiful and full of cars doing five kilometres an hour. Romance, yaar.'),
    line('taxi', 'mosque', 'Mosque drop is fine. Courtyard is for walking, not for my taxi. I stop outside, you go in peace.', 'Faisal Mosque'),
    line('taxi', 'weather', 'Fog in January, I drive like my grandmother. Hills disappear, brake lights appear. Fun morning.'),
    line('taxi', 'weather', 'Monsoon rain and Islamabad roads become rivers for twenty minutes. Then everyone pretends it was nothing.'),
    line('taxi', 'greeting', 'Kahan jana hai? Sit, sit. Meter on, AC on if you want, lecture on petrol free of cost.'),
    line('taxi', 'life', 'My cousin drives Careem. Same petrol, different app, same sigh at the pump.'),
    line('taxi', 'life', 'I keep a notebook of fares. Petrol column is the one that keeps growing. Depressing little book.'),
    line('taxi', 'food', 'Best break is a dhaba chai and a paratha. Fuel for me, fuel for the car. One of those is cheaper.'),
    line('taxi', 'life', 'Tourists ask for the scenic route. Scenic route is longer. Longer is more petrol. I still take it, I am not a monster.'),
  ],

  metro: [
    line('metro', 'life', 'My family is abroad. I am studying. That is the whole update, honestly.'),
    line('metro', 'life', 'Ammi is in Dubai, I am in Islamabad with a timetable and a metro card. Modern family.'),
    line('metro', 'student', 'Going to campus. If this bus is late my attendance is a rumour.'),
    line('metro', 'metro', 'Recharge the card before you queue. The machine always picks the longest line to be slow in.'),
    line('metro', 'metro', 'Red Line is the one. Secretariat to Saddar. After that you are in Pindi and the snacks get better.'),
    line('metro', 'metro', 'These buses have their own lane. First time I rode it I felt like the city had discovered a cheat code.'),
    line('metro', 'metro', 'Ladies compartment is that side. Do not wander in looking confused, aunties will rearrange your destiny.'),
    line('metro', 'metro', 'It comes every few minutes. Still, somehow, the one I need is always the one that just left.'),
    line('metro', 'life', 'I do this ride every day. Same stops, same faces, one uncle who always has cricket scores.'),
    line('metro', 'life', 'Brother is in Canada, sister in the UK. Family WhatsApp is three time zones and one argument about biryani.'),
    line('metro', 'student', 'Exams next week. I am revising on the metro because the hostel Wi-Fi has given up on life.'),
    line('metro', 'food', 'Get off at a stop near a markaz and the samosa situation improves immediately.'),
    line('metro', 'weather', 'Summer metro is a fridge on wheels. Outside is an oven. I plan my day around that, not gonna lie.'),
    line('metro', 'pindi', 'I live Pindi side, study Isloo side. Metro made that possible. Before this it was van, dust, and destiny.'),
    line('metro', 'greeting', 'Is this the one towards Secretariat? Haan? Shukriya. I always ask twice.'),
    line('metro', 'life', 'Phone battery at twelve percent, assignment due, metro delayed. Character development, they call it.'),
    line('metro', 'city', 'I get off near Blue Area and walk. Cheaper than a taxi, and my steps app thinks I am an athlete.'),
    line('metro', 'life', 'Everyone on this bus is either going to work, going to class, or going to a wedding. No in-between.'),
  ],

  student: [
    line('student', 'life', 'My family is abroad. I am studying. Rent, chai, and group projects. That is the triangle.'),
    line('student', 'student', 'QAU campus is huge. You can get lost between departments and end up making a new friend and missing class.'),
    line('student', 'student', 'NUST, FAST, COMSATS, Bahria, Air. Islamabad is basically a city of campuses with houses in between.'),
    line('student', 'student', 'The library is named after Dr. S. M. Junaid Zaidi, who ran COMSATS for years. We mostly use it to find a plug socket.', 'COMSATS University'),
    line('student', 'student', 'Meet at the library. If you cannot find it, look for the clock. If you are late, the clock already knows.', 'COMSATS University'),
    line('student', 'life', 'That lawn is where assignments go to be discussed and never written.', 'COMSATS University'),
    line('student', 'food', 'Class is in Academic Block II, chai is at the other end of campus. Guess which walk I never complain about.', 'COMSATS University'),
    line('anyone', 'student', 'The rows of solar panels by the wall are the car park. Shade for the cars, power for the university.', 'COMSATS University'),
    line('student', 'student', 'Viva tomorrow. I have read the first slide and a motivational quote. We move.'),
    line('student', 'food', 'Hostel food builds character. Markaz food builds happiness. Guess where I am going.'),
    line('student', 'life', 'Stipend lands, petrol and printing eat it, chai finishes the rest. Academic life.'),
    line('student', 'hills', 'Trail 3 on Sunday is our personality. Monday we cannot climb the stairs to class.', 'Daman-e-Koh'),
    line('student', 'city', 'F-7 and F-6 markaz after class. Everyone is there, even people who said they were going home to study.'),
    line('student', 'cricket', 'If Pakistan is batting, the library empties. If Pakistan is bowling, the library empties faster.'),
    line('student', 'greeting', 'You from around here? I am from Multan originally. Islamabad still feels like a very clean group project.'),
    line('student', 'weather', 'Fog season means 8 a.m. class is a myth. The bus, the road, and my willpower all disappear.'),
    line('student', 'life', 'Group chat says meeting at Centaurus. Half of us will be late and call it Islamabad Standard Time.', 'The Centaurus'),
    line('student', 'pakistan', 'Taxila trip for the history course. We learned more at the dhaba on the way back, but the ruins were cool.'),
    line('student', 'life', 'Parents call every night. Have you eaten, have you prayed, have you become a doctor yet. Standard.'),
  ],

  office: [
    line('office', 'city', 'Blue Area meeting at three. It is already three. This is fine. This is not fine.', 'Blue Area'),
    line('office', 'life', 'I work in an office with a hill view. I look at the Margallas and then at my inbox. Guess which one wins.'),
    line('office', 'life', 'Lunch plan was salad. Lunch reality was biryani from the place downstairs. No regrets, some consequences.'),
    line('office', 'city', 'Constitution Avenue looks calm until a convoy decides the road belongs to it.', 'Constitution Avenue'),
    line('office', 'life', 'Islamabad offices close and the whole city tries to go home at once. Metro, taxi, prayer, repeat.'),
    line('office', 'weather', 'Summer dress code is a negotiation between the AC and the walk from the car.'),
    line('office', 'greeting', 'Sorry, on a call. Actually I am not. I just needed a reason to stand outside for two minutes.'),
    line('office', 'life', 'Client is in Karachi, boss is in a meeting, I am in Blue Area holding a coffee like a shield.'),
    line('office', 'food', 'Best office perk is a chai dhaba that knows your order. Mine knows I want it karak and I want it now.'),
    line('office', 'pindi', 'Half my team lives in Pindi. Metro made them on time. Traffic used to make them philosophers.'),
  ],

  shop: [
    line('shop', 'life', 'Come in, come in. Looking is free. Buying is also free if you bargain like family.'),
    line('shop', 'life', 'Last price. Okay, last last price. After that I am working for free and my children will ask questions.'),
    line('shop', 'food', 'Fresh kinnow, sweet ones. Winter fruit, no debate. Taste one, then we talk numbers.'),
    line('shop', 'sectors', 'This markaz has everything. Tailor, pharmacy, bakery, and a shop that sells phone covers for phones that no longer exist.'),
    line('shop', 'life', 'Tourist price and local price are cousins, not twins. Smile, ask nicely, we will meet in the middle.'),
    line('shop', 'greeting', 'Ji, kya chahiye? Shawl, khussa, fridge magnet of Faisal Mosque? I have a little of everything.'),
    line('shop', 'weather', 'Monsoon stock is umbrellas. They sell out the first proper rain, every year, as if rain is a surprise.'),
    line('shop', 'saidpur', 'Saidpur shops have crafts and galleries. Prices have opinions. The view is still free.', 'Saidpur Village'),
    line('shop', 'life', 'Card machine is down. Cash is king. JazzCash is the crown prince. We will figure it out.'),
    line('shop', 'food', 'Try the bakery biscuits. Islamabad aunties have ranked them. I am not allowed to disagree.'),
  ],

  chai: [
    line('chai', 'food', 'Doodh patti or green tea? Trick question. You want doodh patti. Everyone wants doodh patti.'),
    line('chai', 'food', 'Karak chai, one rusk, and the city makes sense again. Sit, the kettle is already angry.'),
    line('chai', 'life', 'This stall has heard every exam result, every cricket collapse, and every petrol complaint in the sector.'),
    line('chai', 'cricket', 'Match night I put the TV on a crate. Suddenly I have forty cousins I have never met.'),
    line('chai', 'weather', 'Fog morning chai hits different. You cannot see the hills, but you can see the cup. Priorities.'),
    line('chai', 'greeting', 'Ek chai? Do? Theek hai, do. Sugar? Batao, I will pretend I remember next time.'),
    line('chai', 'life', 'Office people come at eleven. Students come when they should be in class. Uncles come to solve Pakistan.'),
    line('chai', 'food', 'Paratha with chai is breakfast, lunch, and sometimes dinner. I do not make the rules.'),
    line('chai', 'pindi', 'Pindi chai is stronger, they say. I say chai is chai if the milk is honest.'),
    line('chai', 'life', 'If the news is loud, I turn it down and turn the kettle up. Better for business, better for blood pressure.'),
  ],

  hiker: [
    line('hiker', 'hills', 'Trail 3 before sunrise. Headlamp, water, and the monkeys still asleep. Best version of this city.', 'Daman-e-Koh'),
    line('hiker', 'hills', 'I lost a banana to a monkey on Trail 5. No fight. I just accepted the new management.', 'Daman-e-Koh'),
    line('hiker', 'hills', 'Daman-e-Koh is the warm-up. Pir Sohawa is the actual climb. People mix those up and then text me from a rock.', 'Daman-e-Koh'),
    line('hiker', 'hills', 'Trail 6 behind the mosque is quieter. Birds, shade, and fewer people taking selfies with the minarets.', 'Faisal Mosque'),
    line('hiker', 'weather', 'Summer hike starts at six or it does not start. By nine the trail is a toaster.'),
    line('hiker', 'weather', 'After rain the Margallas smell like pine and wet stone. Also the path tries to eat your shoes.'),
    line('hiker', 'hills', 'There are leopards in the park, they say. I have only met monkeys and one very confident dog.'),
    line('hiker', 'greeting', 'You going up? Take water. The viewpoint is closer than it looks and further than your legs believe.'),
    line('hiker', 'hills', 'From the ridge you can see the sector grid like a board game. Then you come down and get stuck at a markaz. Balance.'),
    line('hiker', 'life', 'Office workers hike in dress shoes sometimes. I respect the ambition. I do not respect the shoes.'),
    line('hiker', 'weather', 'Winter ridge is cold and clear. You can see forever, including Pindi, which is a lot of forever.'),
    line('hiker', 'saidpur', 'Come down towards Saidpur if you want food after the trail. Village first, city later.', 'Saidpur Village'),
  ],

  uncle: [
    line('uncle', 'islamabad', 'When I came here the sectors were half empty and the deer were less shy. Now even the monkeys have traffic opinions.'),
    line('uncle', 'cricket', '1992. I remember where I was sitting. If you do not, you are too young and I will tell you anyway.'),
    line('uncle', 'life', 'Beta, in my day petrol was cheap and we still complained. Tradition must continue.'),
    line('uncle', 'pindi', 'Pindi people are warmer. Islamabad people are punctual. I live in both moods, depending on the road.'),
    line('uncle', 'food', 'Real nihari is a morning food. These young people eat pizza at breakfast and wonder why the day feels wrong.'),
    line('uncle', 'pakistan', 'Taxila is right there and people fly to Dubai for a weekend. Go see your own ruins first, na.'),
    line('uncle', 'weather', 'This fog is nothing. 1980s fog, you could lose a Suzuki in it. Now everyone has fog lights and still drives like poets.'),
    line('uncle', 'greeting', 'Kahan se ho? Achha. Stay for chai. I have views on cricket, mangoes, and the metro. In that order.'),
    line('uncle', 'sectors', 'F-6 used to be the edge of town. Now the edge of town has moved and my knees have opinions about that.'),
    line('uncle', 'mosque', 'I remember when the mosque was still rising. Now it is the postcard. Time is rude like that.', 'Faisal Mosque'),
    line('uncle', 'life', 'My son says the city is boring. I say boring is a blessing. Try living somewhere the horn never sleeps.'),
    line('uncle', 'cricket', 'Hockey was our game. Then cricket arrived with a TV and a nation of coaches on every sofa.'),
  ],

  auntie: [
    line('auntie', 'greeting', 'Beta, have you eaten? Do not say chai is enough. Chai is not a meal, no matter what students claim.'),
    line('auntie', 'life', 'Tomato prices again. I remember when a kilo did not require a family meeting.'),
    line('auntie', 'weather', 'This heat is not normal. Every summer is not normal. I have been saying this since 1998.'),
    line('auntie', 'sectors', 'Markaz in the evening is the real news channel. You learn who is visiting, who is moving, who bought a new car.'),
    line('auntie', 'food', 'If you are going to Pindi, bring back jalebi. The ones here are fine. The ones there are a personality.'),
    line('auntie', 'life', 'My daughter is in Manchester. She says it rains. I say come home, we have mangoes and opinions.'),
    line('auntie', 'mosque', 'Friday I go early. Good spot, less rush, and I can watch the hills while I wait.', 'Faisal Mosque'),
    line('auntie', 'weather', 'Jacaranda season is the only time my husband agrees to a walk. Purple trees, suddenly he is a poet.'),
    line('auntie', 'life', 'Wedding next week. If the tailor says kal, it means next kal. Plan accordingly.'),
    line('auntie', 'city', 'Centaurus is nice, but the markaz bakery still wins. Mall lighting cannot compete with fresh naan.', 'The Centaurus'),
    line('auntie', 'greeting', 'You look tired. Sit. Water? Biscuit? No arguments, I have already decided.'),
    line('auntie', 'pakistan', 'Independence Day the kids want flags and ice cream. I want them home before the fireworks get ideas.'),
  ],

  kid: [
    line('kid', 'hills', 'The monkeys took my chips. Appa said I told you so. The monkey did not say sorry.', 'Daman-e-Koh'),
    line('kid', 'cricket', 'I am batting. If the ball goes on the roof it is six and also we have to get the ball.'),
    line('kid', 'life', 'School bus is late. I am not late. The bus is late. Please tell my teacher that.'),
    line('kid', 'food', 'Gola ganda is the best invention. Ice, syrup, and your tongue turns a colour that worries adults.'),
    line('kid', 'mosque', 'The mosque looks like a tent for giants. I asked. Nobody said I was wrong.', 'Faisal Mosque'),
    line('kid', 'lake', 'Rawal Lake has boats. I want the boat. Ammi wants the photos. We are in talks.', 'Rawal Lake'),
    line('kid', 'greeting', 'Are you a tourist? Tourists give better answers. Locals just say go ask your mother.'),
    line('kid', 'sectors', 'I live in G-9. My friend lives in F-10. We say it like secret codes.'),
    line('kid', 'weather', 'Fog day means school might start late. I am praying for fog. Respectfully.'),
    line('kid', 'life', 'If I finish homework I can play. If I play first I cannot finish homework. This system is unfair.'),
  ],

  driver: [
    line('driver', 'life', 'Suzuki, bike, taxi, metro, everyone is trying to reach the same signal. Islamabad traffic is a group hug with horns.'),
    line('driver', 'life', 'Petrol, diesel, CNG, the pump is a mood. I check the board like it is a cricket score.'),
    line('driver', 'pindi', 'Faizabad flyover is where patience goes to retire. I have aged there.'),
    line('driver', 'city', 'Service road, always. Main road is for people who enjoy brake lights as scenery.'),
    line('driver', 'weather', 'First rain and every driver forgets the road can be wet. I drive like I am carrying soup.'),
    line('driver', 'hills', 'Margalla Road evening is beautiful and slow. People stop for photos in the middle of the lane. Art, apparently.'),
    line('driver', 'metro', 'When the metro lane is empty I feel personally attacked. My lane is never empty.'),
    line('driver', 'greeting', 'Side do, bhai. Yes you. The one looking at the hills. Hills will wait. I will not.'),
    line('driver', 'life', 'School van hours are sacred. Tiny uniforms, sudden stops, and parents who think the road is a driveway.'),
    line('driver', 'pindi', 'Going Pindi? Leave early or leave tomorrow. Those are the two honest options at rush hour.'),
  ],

  visitor: [
    line('visitor', 'greeting', 'Sorry, is this F-7 or F-8? The letters are doing a lot of work and I am new.'),
    line('visitor', 'islamabad', 'I came from Karachi. The air here feels like a different country. Also I can hear birds. Suspicious.'),
    line('visitor', 'islamabad', 'Lahore friend said Islamabad is quiet. He was right. I keep waiting for a horn and then feeling guilty.'),
    line('visitor', 'mosque', 'I have seen pictures of Faisal Mosque my whole life. In person the hills make it look even more unreal.', 'Faisal Mosque'),
    line('visitor', 'hills', 'We did Daman-e-Koh at night. The city lights in a grid. I took forty photos and none of them did it justice.', 'Daman-e-Koh'),
    line('visitor', 'saidpur', 'Saidpur feels like a film set, then you remember people actually live around here. Lovely evening.', 'Saidpur Village'),
    line('visitor', 'monument', 'The monument is bigger than I thought. And the museum inside the petals is full of little paintings.', 'Pakistan Monument'),
    line('visitor', 'food', 'Someone told me to try chapli kebab and I have been thinking about it since breakfast.'),
    line('visitor', 'pakistan', 'I am doing Taxila tomorrow, then maybe Murree if the weather holds. Classic first-timer loop.'),
    line('visitor', 'directions', 'How do I get to the metro from here? I can read a map. I cannot read a sector number yet.'),
    line('visitor', 'weather', 'They said Islamabad is pleasant. Nobody mentioned June. I have become a person who talks about AC.'),
    line('visitor', 'pindi', 'Is Rawalpindi far? Everyone says twin city like that explains the traffic. It does not.'),
  ],
}

/** Every line, in one list. */
export const ALL_TALK: readonly Line[] = Object.values(TALK).flat()

/** Lines that belong near a landmark or area, plus the general ones with no place. */
export function talkNear(place: string, who?: Who): Line[] {
  const pool = who ? TALK[who] : ALL_TALK
  return pool.filter((item) => !item.place || item.place === place)
}

/** A line at random. `who` keeps it in character; `place` prefers lines for that spot. */
export function pickTalk(who: Who = 'anyone', place?: string): Line {
  const nearby = place ? talkNear(place, who) : [...(who ? TALK[who] : ALL_TALK)]
  const pool = nearby.length ? nearby : [...TALK[who]]
  return pool[Math.floor(Math.random() * pool.length)]
}

/** Lines this person can say here, falling back to anyone if their own list is empty. */
export function linesFor(who: Who, place?: string): Line[] {
  const own = place ? talkNear(place, who) : [...TALK[who]]
  if (own.length) return own
  return place ? talkNear(place, 'anyone') : [...TALK.anyone]
}
