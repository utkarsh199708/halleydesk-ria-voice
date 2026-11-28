/* What each customer answer means, in English, for the understanding layer. The live runtime translates the
   customer's speech to English and matches it against these, so hints and examples are English in every
   language. The words a customer says in each language are in the language packs (replies). */

export interface IntentMeta { hint: string; examples: string[] }

export const INTENT_META: Readonly<Record<string, IntentMeta>> = {
  me: { hint: 'Confirms they are the person Ria asked for', examples: ['Yes, speaking', 'Yes, this is him', 'Yes, it is me', 'Speaking', 'That is me'] },
  family: { hint: 'Someone else answered; the customer is not available right now', examples: ['He is not here right now', 'She is not available', 'I am his wife', 'This is her son, she is out', 'Not at home'] },
  wrongnum: { hint: 'This number does not belong to the customer', examples: ['Wrong number', 'No one by that name here', 'You have the wrong number', 'I do not know this person'] },
  robot: { hint: 'Asks whether Ria is a robot or who is calling', examples: ['Are you a robot?', 'Is this a machine?', 'Who is this?', 'Am I talking to a computer?', 'Why are you calling?'] },
  human: { hint: 'Wants to speak to a person', examples: ['I want to talk to a person', 'Connect me to a human', 'Can I speak to an agent?', 'Give me someone from the office', 'Put me through to a real person'] },
  dnc: { hint: 'Asks not to be called again', examples: ['Do not call me again', 'Stop calling me', 'Remove my number', 'Never call this number', 'Please do not disturb me again'] },
  go: { hint: 'Has a minute and wants to hear more', examples: ['Yes, go ahead', 'Tell me', 'Okay', 'Yes, I have a minute', 'Sure, what is it?'] },
  busy: { hint: 'Busy now and wants a call later', examples: ['I am busy right now', 'I am driving', 'Call me later', 'Not now', 'I am in a meeting'] },
  renew: { hint: 'Wants to renew at the premium Ria said', examples: ['Yes, let us renew it', 'Send me the link', 'Okay, renew', 'I will pay', 'Go ahead with the renewal'] },
  price: { hint: 'Finds the premium too high or asks for something cheaper', examples: ['That is too high', 'Anything cheaper?', 'Too expensive', 'It is costly', 'Last year it was less'] },
  later: { hint: 'Wants to be called back later', examples: ['Can you call me later?', 'Call me tomorrow', 'Call back in the evening', 'Later please', 'I will think and tell you'] },
  elsewhere: { hint: 'Has already renewed this policy somewhere else', examples: ['I already renewed it', 'Already done', 'I renewed last week', 'Done through my dealer', 'It is renewed already'] },
  sold: { hint: 'Has sold the vehicle', examples: ['I sold that vehicle', 'The car is sold', 'I do not have that bike anymore', 'Sold it last month'] },
  notint: { hint: 'Not interested in renewing', examples: ['Not interested', 'No thanks', 'I do not want it', 'I will do it myself', 'I will renew through the dealer'] },
  wa: { hint: 'WhatsApp is fine for the payment link', examples: ['WhatsApp is fine', 'Send it on WhatsApp', 'Yes, WhatsApp', 'Okay', 'Fine'] },
  sms: { hint: 'Wants the payment link by SMS', examples: ['Send an SMS', 'SMS please', 'Text message', 'I do not use WhatsApp', 'Message me'] },
  card: { hint: 'Offers to give card number, OTP, password or bank details on the call', examples: ['Can I give you my card number?', 'I will tell you the OTP', 'Take my card details', 'Note my CVV', 'I will give the UPI PIN'] },
  q1: { hint: 'Chooses the first alternative quote', examples: ['Option one', 'The first one', 'First option please', 'I will take the first', 'Number one'] },
  q2: { hint: 'Chooses the second alternative quote', examples: ['Option two', 'The second one', 'Second option please', 'I will take the second', 'Number two'] },
  details: { hint: 'Wants the details sent by message to think it over', examples: ['Just send me the details', 'Send it on WhatsApp, I will check', 'Let me think about it', 'Send me the quotes', 'I will decide later'] },
  discount: { hint: 'Still finds it too high and asks for a discount', examples: ['Can you give a discount?', 'Still too high', 'Reduce the price', 'Any offer?', 'Give me a better price'] },
  yes: { hint: 'Says yes', examples: ['Yes', 'Yes please', 'Sure', 'Okay', 'Fine'] },
  no: { hint: 'Says no', examples: ['No', 'No thanks', 'Not needed', 'Not required', 'No need'] },
  right: { hint: 'Confirms the time Ria repeated', examples: ['Yes, that is right', 'Correct', 'Yes', 'That works', 'Okay'] },
  skip: { hint: 'Prefers not to say', examples: ['I would rather not say', 'Skip it', 'Not telling', 'Does not matter', 'Leave it'] },
  ok: { hint: 'Agrees and thanks Ria', examples: ['Okay, thank you', 'Fine', 'Okay', 'Thanks', 'Alright'] },
  eve: { hint: 'Asks to call after 6 in the evening', examples: ['Call after 6 pm', 'In the evening', 'After six', 'Evening is better'] },
  mor: { hint: 'Asks to call tomorrow morning', examples: ['Try tomorrow morning', 'Tomorrow morning', 'Call in the morning', 'Morning tomorrow'] },
  time: { hint: 'Names another day or time to be called', examples: ['Call me at 5', 'Tomorrow at 3 pm', 'After lunch tomorrow', 'Saturday morning at 11'] },
  insother: { hint: 'Renewed with an insurer not in the list', examples: ['With another company', 'A different insurer', 'Through my bank'] },
  expsame: { hint: 'The new policy ends about a year from now', examples: ['Next year, same time', 'Around the same date next year', 'One year from now'] },
  expskip: { hint: 'Does not know when the new policy ends', examples: ['I am not sure', 'I do not know', 'Not sure', 'No idea'] },
  lang: { hint: 'Asks Ria to speak another language', examples: ['Can you speak another language?', 'Please talk in my language', 'I do not understand this language'] },
};
