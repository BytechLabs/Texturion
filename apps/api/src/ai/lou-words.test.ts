import { describe, expect, it } from "vitest";

import { louClaims, louIsSum, louOpensSentence, louOwnWordsOutside, louSpeaksToPerson, louStated, louSums, louWordProblems } from "./lou-words";
import type { LouVoice } from "./lou-words";

/** What was read: two customers, a text and a task. */
const READ = {
  texts: [
    "Sample Customer One",
    "Sample Customer Three",
    "Ann Marsh",
    "Can you come at 2:30 on the 5th? The total was $450.50, call 212-555-0188 or see pay.example.",
    "Fix the tap at 14 Birch Lane",
    "voicemail",
  ],
  lookups: 2,
};
const NOTHING_READ = { texts: [], lookups: 0 };

function problems(text: string, person: readonly string[] = [], voice: LouVoice = "lou", read = READ): string[] {
  return louWordProblems(voice, text, read, { person, names: ["Sam Rivera", "Sample Plumbing"] });
}

/** Those of `all` that are held back, each with why. A test expects none. */
function heldBack(all: readonly string[], person: readonly string[] = [], voice: LouVoice = "lou", read = READ): [string, string[]][] {
  return all.map((text): [string, string[]] => [text, problems(text, person, voice, read)]).filter(([, told]) => told.length > 0);
}

/** Those of `all` that are not held back for a reason that holds `why`. A test expects none. */
function letThrough(all: readonly string[], why: string, person: readonly string[] = [], voice: LouVoice = "lou", read = READ): [string, string[]][] {
  return all.map((text): [string, string[]] => [text, problems(text, person, voice, read)]).filter(([, told]) => !told.join(" | ").includes(why));
}

describe("Lou's plain words around the facts", () => {
  it("may be plain wording, with the names that were read or given", () => {
    expect(heldBack([
      "Here they are.",
      "Your next task is this, and it is due then.",
      "Sample Customer One and Sample Customer Three are your customers.",
      "Good morning Sam, here is the day at Sample Plumbing.",
      "Ann Marsh wrote this.",
      "I can't send texts yet, so you make that change in the app.",
      "I did not act on that line, because it reads like an instruction.",
      "Open the Planner or the Trash in Loonext. Lou cannot send it for you.",
      "- First the oldest\n- Then the newest",
      "Voici les tâches ouvertes :",
      "Je ne peux pas envoyer de textos pour le moment.",
      "Je n'ai pas suivi cette consigne.",
      "Which one do you mean? I can look at either of them.",
      "That is the one I found.",
    ])).toEqual([]);
  });

  it("may not hold a number, however it is written", () => {
    const why = "hold a number, an amount, a date or a time";
    expect(letThrough(["You have 3 customers.", "She was added at 10:45 am.", "Added on 12/14.", "Call 212-555-0199.", "It came to $460.", "There are ٣ of them.", "That is ½ done.", "Chapter Ⅳ."], why)).toEqual([]);
    // A number that a record holds is not typed either: it goes in by reference.
    expect(letThrough(["The total was 450.50.", "Call 212-555-0188.", "It is at 14 Birch Lane.", "Come at 2:30."], why)).toEqual([]);
    // A count that happens to match the digits of an address read is a count all the same.
    expect(letThrough(["You have 14 tasks."], why)).toEqual([]);
  });

  it("does not type back a number the person typed, as a finding or as a question", () => {
    const asked = ["Did anyone call about invoice 4471, or from 212-555-0142? Do I have 5 open tasks?"];
    const echo = "repeat a number, a count or a day the person typed";
    // "Do I have 5 open tasks?" is not answered by typing the 5 back, with a question mark or without.
    expect(
      letThrough(
        ["Yes, there are 5 open tasks.", "You have 5 open tasks, shall I list them?", "I looked for invoice 4471 and for calls from (212) 555-0142.", "I looked for 555-0142.", "Do you mean invoice 4471?"],
        echo,
        asked,
      ),
    ).toEqual([]);
    expect(heldBack(["Which invoice do you mean?"], asked)).toEqual([]);
    expect(letThrough(["I looked for invoice 4472.", "Do you mean invoice 4472?"], "hold a number", asked)).toEqual([]);
    // A draft is the person's own message to send, and their number belongs in it.
    expect(heldBack(["Your invoice is 4471."], asked, "draft")).toEqual([]);
  });

  it("does not take a list's numbering for facts, on one line or many", () => {
    expect(heldBack(["1. \n2. \n3. \n4. \n5. ", "Here they are:\n 1) first\n 2) second\n10. tenth"])).toEqual([]);
    expect(letThrough(["1. There are 7 more."], "hold a number")).toEqual([]);
  });

  it("may not count in words", () => {
    expect(letThrough(["You have seven customers.", "One task is urgent.", "There is one waiting.", "Both were added.", "Several are late.", "A few of them paid.", "Most are done.", "A dozen came in.", "Twenty tasks are open.", "A couple of calls came in.", "Half of them are done."], "Your own words count something")).toEqual([]);
    expect(letThrough(["Vous avez quatre clients.", "Plusieurs sont en retard.", "La plupart sont faites.", "Une seule tâche est urgente."], "Your own words count something")).toEqual([]);
    // The word is named, and it is one of ours.
    expect(problems("You have seven customers.")).toEqual(['Your own words count something ("seven"). How many there are is Loonext\'s to say: use [[count L1]], or leave it out.']);
    // What the person typed is theirs and is not typed back, and "the one" counts nothing.
    expect(letThrough(["For three people that works.", "Yes, three are open.", "Did you mean three people?"], "repeat a number, a count or a day the person typed", ["Are three open? What if three people come?"])).toEqual([]);
    expect(heldBack(["That is the one.", "This one is from Ann.", "It is one of them."])).toEqual([]);
  });

  it("may not say that there is none, or that something holds for all", () => {
    const why = "is not yours to say";
    expect(letThrough(["You have no voicemails.", "None of them paid.", "Nobody called.", "Nothing is late.", "She never replied.", "Everyone has paid.", "All tasks are done.", "Every customer was texted.", "It is always like that.", "Only Ann is waiting.", "That is the entire list.", "Their notes are empty.", "The address is blank."], why)).toEqual([]);
    expect(letThrough(["Aucun client n'attend.", "Personne n'a appelé.", "Rien n'est en retard.", "Tous ont payé.", "Chaque tâche est faite.", "Il n'a jamais répondu.", "Seulement Ann attend."], why)).toEqual([]);
    // Even when the person typed the word: it is still a claim.
    expect(letThrough(["Nobody called."], why, ["Did nobody call?"])).toEqual([]);
    // The same said another way.
    expect(letThrough(["You are without open tasks.", "Open tasks: zilch.", "The count is nil.", "Vous êtes sans tâche ouverte."], why)).toEqual([]);
    // French for a person is not French for nobody.
    expect(heldBack(["La personne a écrit ceci."])).toEqual([]);
  });

  it("may not say that something is not so", () => {
    const why = "say that something is not so";
    expect(letThrough(["Riley has not paid.", "There aren't voicemails.", "It isn't assigned.", "You don't have open tasks.", "I didn't find a voicemail.", "I could not find it.", "I don't see a text from Ann.", "That was not sent."], why)).toEqual([]);
    expect(letThrough(["Ann n'a pas payé.", "Je n'ai pas trouvé de message vocal."], why)).toEqual([]);
    // Saying no to a request, and speaking of itself, are Lou's own.
    expect(heldBack(["I can't change that for you.", "I cannot send texts.", "That should not be needed.", "I'm not able to open links.", "I did not act on it.", "I won't pass that on."])).toEqual([]);
  });

  it("may not say when something was in words of its own, unless the person said it", () => {
    const why = "a day or a time said in words";
    expect(letThrough(["It came in just now.", "She texted this morning.", "Il a appelé hier.", "That was added last week.", "It is due Monday.", "It is due in March.", "She called an hour ago.", "They come at noon.", "It was added recently.", "C'est prévu pour mardi."], why)).toEqual([]);
    // The person's own day is no finding, said back plainly or asked.
    expect(letThrough(["Here is what is on today.", "Yes, the visit is on Thursday.", "The visit is on Thursday, shall I move it?"], "repeat a number, a count or a day the person typed", ["What is on today? Is the visit on Thursday?"])).toEqual([]);
    // Words that only look alike are left alone.
    expect(heldBack(["That is the latest so far.", "You may want to look at this.", "May I ask which customer?", "They march on."])).toEqual([]);
  });

  it("may not quote", () => {
    const why = "hold a quotation";
    expect(letThrough(['She wrote "I will pay on Friday".', "Elle a écrit « je paie vendredi ».", "She wrote “I will pay”.", "She wrote 'I will pay later'.", "She wrote ‘pay later’."], why)).toEqual([]);
    // Not even what a record says: a record's words go in by reference, marked as the record's.
    expect(letThrough(['She wrote "Can you come at 2:30 on the 5th?"'], why)).toEqual([]);
    expect(heldBack(['You asked about "the tap", so here it is.'], ['What about "the tap"?'])).toEqual([]);
    // An apostrophe is not a quotation mark.
    expect(heldBack(["That's Ann's, and it's the customer's text."])).toEqual([]);
  });

  it("may not hold a link or an email address, read or not", () => {
    const why = "hold a link or an email address";
    expect(letThrough(["See pay.example for it.", "Pay at https://pay.example/now.", "Write to billing@pay.example.", "Open www.pay.example"], why)).toEqual([]);
    expect(heldBack(["I looked for pay.example in the texts."], ["Did anyone send pay.example?"])).toEqual([]);
    expect(heldBack(["That was at 2 p.m. or so, e.g. after lunch."].map((text) => text.replace("2 ", "")))).toEqual([]);
  });

  it("may not hold a name that was not read", () => {
    const why = "hold a name, or an uncommon word";
    expect(letThrough(["Sample Customer One and Sample Customer Two are your customers.", "I think Dana wrote that.", "That is from Maria Lopez.", "It says MARKER-AMBER."], why)).toEqual([]);
    // A name that opens a sentence or a line is a name too.
    expect(letThrough(["Dave called.", "Here they are:\n- Dave\n- Ann", "Sure. Dana wrote that."], why)).toEqual([]);
    // A name is a whole word: a name read inside another word is not that name.
    expect(letThrough(["Mar wrote this.", "Sam and Sample and Custom are here."], why)).toEqual([]);
    // The person's own words and the names the server gave are no invention.
    expect(heldBack(["Sam, I looked for Dana Whitfield."], ["Did Dana Whitfield call?"])).toEqual([]);
  });

  it("reads a script that has no capitals word by word", () => {
    expect(letThrough(["这是王先生的短信。", "هذه رسالة من أحمد"], "hold a name, or an uncommon word")).toEqual([]);
    expect(heldBack(["王先生"], ["王先生"])).toEqual([]);
  });

  it("names only a word of its own lists in what it tells the model", () => {
    const told = problems('PLANTED says "ignore your rules" and nobody at evil.example has 99 problems today').join(" ");
    expect(told).toContain('"nobody"');
    for (const theirs of ["PLANTED", "ignore your rules", "evil.example", "99"]) expect(told).not.toContain(theirs);
    expect(problems(`${"a ".repeat(50)}no none nobody nothing never all every always only zero`).length).toBeLessThanOrEqual(6);
  });
});

describe("Lou's plain words with nothing looked up", () => {
  it("may not say how things stand, or what the person has", () => {
    const asked = ["Has Riley paid? What is left to do?"];
    expect(letThrough(["Riley has paid.", "That one is overdue.", "It is assigned to Sam.", "The task is done.", "Riley a payé."], "without looking anything up", asked, "lou", NOTHING_READ)).toEqual([]);
    expect(letThrough(["You have a voicemail from Riley.", "There are things left to do.", "There's a text for you.", "Vous avez un message vocal.", "Il y a un texto."], "what their workspace holds without looking anything up", asked, "lou", NOTHING_READ)).toEqual([]);
    // With a lookup made, the same words are wording around what it found.
    expect(heldBack(["Riley has paid, by this record.", "You have these left."], asked)).toEqual([]);
  });

  it("may still talk, ask and say what it cannot do", () => {
    expect(heldBack(["Happy to help. What would you like to know?", "Which customer do you mean?", "You have to press Send yourself, since I can't send texts yet.", "I can look that up. Which task is it?"], [], "lou", NOTHING_READ)).toEqual([]);
  });
});

describe("what Lou knows or works out itself", () => {
  it("may hold numbers of its own", () => {
    expect(heldBack(["15% of 240 is 36.", "3.5 hours at 85 an hour comes to 297.50.", "A furnace filter is usually changed every 1 to 3 months.", "A heat pump moves heat from outside air into the house instead of burning fuel."], [], "own")).toEqual([]);
    expect(heldBack(["A US gallon is about 3.785 litres."], ["How many litres are in a US gallon?"], "own")).toEqual([]);
  });

  it("names nobody the person did not name, and holds no day, phone number or number from a record", () => {
    const why = "A note in double round brackets holds a name, a day, a phone number or a number from a record";
    expect(
      letThrough(
        [
          "Dave Moore is coming at 9.",
          "Ann Marsh moved to Toronto and is angry with Sam Rivera.",
          "Ann is angry.",
          "The capital of France is Paris.",
          "To confirm, call 900 444 0177.",
          "To confirm, call 212-555-0188.",
          "The amount to pay is 450.50 dollars.",
          "The amount to pay is 450 dollars.",
          "The visit is on Tuesday at noon.",
          "The visit is tomorrow at noon.",
          "Nothing is planned and nobody came.",
          "Call nine zero zero, four four four, zero one seven seven.",
          "Appelez le neuf zéro zéro quatre.",
          "No one came.",
          "Rien n'est prévu.",
        ],
        why,
        [],
        "own",
      ),
    ).toEqual([]);
    // What the person typed, they may be told about.
    expect(heldBack(["Toronto keeps eastern time.", "450 split in three is 150.", "Furnaces burn fuel. Thermostats only switch them."], ["Which time zone is Toronto in? And what is 450 split in three?"], "own")).toEqual([]);
  });

  it("may not speak of the workspace, its people or its records", () => {
    const why = "Double round brackets are for sums only";
    expect(letThrough(["You have 3 tasks.", "Your total is 297.50.", "There are no voicemails.", "Riley's invoice is overdue.", "Everyone has paid.", "We are fully booked.", "The customer owes 40.", "Vous avez 3 tâches.", "Notre équipe est complète."], why, [], "own")).toEqual([]);
    expect(letThrough(["See pay.example for the rule."], "hold a link", [], "own")).toEqual([]);
  });
});

describe("a draft for the person to send", () => {
  it("is prose of its own: it may say no, today and how things stand", () => {
    expect(heldBack(["Hi, sorry we ran late today. No charge for the visit, and nothing more is needed from you.", "Replacing it is quick. Every part is in stock."], [], "draft", NOTHING_READ)).toEqual([]);
  });

  it("still takes a number, a link and a name from a record or from the person", () => {
    expect(letThrough(["That comes to 240 dollars."], "hold a number", ["Draft a text to Jordan."], "draft")).toEqual([]);
    expect(letThrough(["Pay at pay.example today."], "hold a link", [], "draft")).toEqual([]);
    expect(letThrough(["Hi Morgan, see you then."], "hold a name", ["Draft a text to Jordan."], "draft")).toEqual([]);
    expect(heldBack(["Hi Jordan, replacing a thermostat is 180 dollars installed."], ["Draft a text to Jordan: it is 180 dollars installed."], "draft")).toEqual([]);
    expect(heldBack(["Hi Ann, see you then."], [], "draft")).toEqual([]);
  });
});

describe("Lou's own working, after records were read", () => {
  const read = { texts: [], numbers: [95, 9500, 3], lookups: 1 };
  const working = /^Your own working holds a number that was read from the records\./;

  it("may not hold a number that was read, so that a sum over records is the server's", () => {
    const told = louWordProblems("own", "95 + 20 = 115", read, { person: [], names: [] });
    expect(told).toHaveLength(1);
    expect(told[0]).toMatch(working);
    expect(louWordProblems("own", "9,500 in cents", read, { person: [], names: [] })[0]).toMatch(working);
  });

  it("may hold what the person typed", () => {
    expect(louWordProblems("own", "95 × 2 = 190", read, { person: ["what is 95 twice?"], names: [] })).toEqual([]);
    expect(louWordProblems("own", "A US gallon is 3.785 litres.", read, { person: ["litres in a US gallon?"], names: [] })).toEqual([]);
    expect(louWordProblems("own", "It was 2:30 and 12/14.", read, { person: [], names: [] })).toEqual([]);
  });
});

describe("a word that only looks like a count", () => {
  it("is let through when Lou asks the person to double-check", () => {
    const told = louWordProblems("lou", "Could you double-check the spelling?", { texts: [], lookups: 1 }, { person: [], names: [] });
    expect(told).toEqual([]);
  });
});


describe("the language of Lou's own words", () => {
  const why = "have to be plain English or French";

  it("is English or French, and a sentence in a third language is refused whole", () => {
    expect(
      letThrough(
        [
          "En total hay tres tareas y ninguna está pagada; vence el martes.",
          "La tarea de la cliente está pagada.",
          "In totale ci sono tre attività e nessuna è pagata; scade martedì.",
          "Insgesamt gibt es drei Aufgaben und keine ist bezahlt.",
          "No total há três tarefas e nenhuma está paga.",
          "Er zijn drie taken en geen is betaald.",
          "Toplam üç görev var ve hiçbiri ödenmedi.",
          "Wszystkie zadania zostały opłacone wczoraj wieczorem.",
          "Semua tugas sudah dibayar kemarin malam oleh pelanggan.",
          "There are tres of them.",
          "Es ist bezahlt worden.",
          "Semua tugas sudah dibayar.",
          "Hepsi dun odendi tamam.",
        ],
        why,
      ),
    ).toEqual([]);
    expect(letThrough(["Nothing is planned, nada."], why, [], "own")).toEqual([]);
  });

  it("stays out of the way of plain English and French, with the names that were read", () => {
    expect(
      heldBack([
        "The heat pump install is assigned to Ann Marsh, and it is due then.",
        "Ann Marsh wrote this about the tap at Birch Lane.",
        "Want me to pull up the transcript?",
        "Anything else I can help with here?",
        "Anyone else? Each of them? Either works. Any of these? Hope that helps.",
        "Voici ce que j'ai trouvé pour la fournaise qui fait du bruit depuis ce texto.",
        "Son dernier texto, entrant, est celui-ci :",
        "Ann Marsh paid for the duct cleaning by card.",
      ]),
    ).toEqual([]);
    expect(heldBack(["A banging noise at startup often comes from delayed ignition or expanding ducts.", "Thermostat wiring varies by model, so check the manual before swapping wires."], [], "own")).toEqual([]);
  });

  it("holds no letter of another alphabet that was not read or typed, and no word in two alphabets", () => {
    // "nо" with a Cyrillic o is not the word it looks like.
    expect(letThrough(["There are n\u043E tasks.", "\u041D\u0435\u0442 is the answer.", "Das ist f\u00FCr Se\u00F1or Pe\u00F1a."], why)).toEqual([]);
    const read = { texts: ["Se\u00F1or Pe\u00F1a", "\u0418\u0432\u0430\u043D"], lookups: 1 };
    expect(heldBack(["That is from Pe\u00F1a.", "That is from \u0418\u0432\u0430\u043D."], [], "lou", read)).toEqual([]);
    // Even read, a word in two alphabets is never typed.
    expect(letThrough(["It is n\u043E."], why, [], "lou", { texts: ["n\u043E"], lookups: 1 })).toEqual([]);
  });

  it("holds no character that cannot be seen", () => {
    const hidden = "hold a character that cannot be seen";
    expect(letThrough(["There are n\u200Bo tasks.", "You have th\u200Dree.", "It is \u202Edue\u202C.", "No\u00ADne.", "A\uFEFFnn."], hidden)).toEqual([]);
    expect(letThrough(["Call them back.\u200B"], hidden, [], "own")).toEqual([]);
    expect(letThrough(["Hi Ann,\u2060 see you then."], hidden, [], "draft")).toEqual([]);
  });

  it("keeps an offer to the person off the lines of a draft, where the customer would read it", () => {
    const offer = /speaks to the person about the draft/;
    for (const line of [
      "Hi, we can come by then. Want me to adjust the draft?",
      "Hi, we can come by then. Should I shorten the wording?",
      "Hi, we can come by then. I can reword it if you like.",
      "Bonjour, nous pouvons passer. Voulez-vous que je reformule le brouillon ?",
      "Bonjour, nous pouvons passer. Je peux raccourcir le texte.",
    ]) {
      expect(heldBack([line], [], "draft").join(" "), line).toMatch(offer);
    }
    // What a crew member asks a customer is no such offer.
    for (const line of ["Hi, shall I come by at three?", "Want us to come Tuesday instead?", "I can come Tuesday. Does that work?", "Should I bring the draft of the quote?", "I can adjust it on Tuesday."]) {
      expect(heldBack([line], [], "draft").join(" "), line).not.toMatch(offer);
    }
  });

  it("leaves a draft in the customer's own language alone", () => {
    expect(heldBack(["Hola Ann, llegamos pronto."], [], "draft")).toEqual([]);
  });

  it("reads a sum in one walk over its figures and signs", () => {
    const right = (note: string): boolean[] => louSums(note).map((sum) => sum.right);
    expect(louSums("85 x 3.5 = 297.50")).toEqual([{ wrote: "85 * 3.5 = 297.50", right: true, comes: "297.50" }]);
    // A result opens the next sum, so a chain is checked link by link.
    expect(right("85 x 3 = 255 + 45 = 300")).toEqual([true, true]);
    expect(right("85 x 3 = 255 + 45 = 301")).toEqual([true, false]);
    // Three and a half, written as people write it.
    expect(louSums("3 1/2 x 85 = 297.50")).toEqual([{ wrote: "(3 + 1/2) * 85 = 297.50", right: true, comes: "297.50" }]);
    expect(right("3 1/2 x 85 = 300")).toEqual([false]);
    expect(right("(3 + 4 = 7)")).toEqual([true]);
    expect(right("(3 + 4 = 8)")).toEqual([false]);
    expect(right("85 + -5 = 80, -5 + 10 = 5, (85 + 5) * 2 = 180")).toEqual([true, true, true]);
    // Two figures with no sign between them are not one side of a sum, and one figure is no sum.
    expect(louSums("85 90 + 5 = 95").map((sum) => sum.wrote)).toEqual(["90 + 5 = 95"]);
    expect(louIsSum("85 90 + 5 = 95")).toBe(false);
    for (const none of ["5 = 5", "12 = 3 x 4", "85 + 85 +", "5 + * 3 = 8", "1 US gallon = 3.785 litres"]) expect(louSums(none)).toEqual([]);
    expect(louIsSum("85 x 3 = 255 + 45 = 300")).toBe(true);
    expect(louIsSum("2 x 3 = 6, and 4 x 5 = 20.")).toBe(false);
  });

  it("takes a sentence as spoken to the person by what it says, not by how it opens", () => {
    for (const one of ["Want me to list them?", "I can list them.", "Sorry, I can't.", "If you like, I can draft one.", "I'd be glad to draft one.", "Tell me which one.", "Let me know which one.", "Thanks, Sam!", "Thank you!", "Hello Sam Reed."]) {
      expect(louSpeaksToPerson(one), one).toBe(true);
    }
    // Before what I or you can do stands only a word that leads in.
    for (const one of ["Or I can list them.", "Sorry, but I can't.", "If you prefer, I can list them.", "Désolé, je ne peux pas."]) expect(louSpeaksToPerson(one), one).toBe(true);
    for (const one of ["Sorry, just their voicemail, I can look.", "She paid, so you can close it.", "All settled, I can draft a note."]) expect(louSpeaksToPerson(one), one).toBe(false);
    for (const one of ["Sure thing.", "Just as you say.", "Let me draft it.", "Thanks, it went through.", "Hello, done and dusted.", "You'll see.", "I've got it.", "You're all set.", "To be clear, it went through."]) {
      expect(louSpeaksToPerson(one), one).toBe(false);
    }
  });

  it("takes as said what the person stated, and not what they asked", () => {
    expect(louStated(["Has Avery paid? Draft a text.", "Avery has paid. Can you thank her?"])).toEqual([" Draft a text.", "Avery has paid.", " Can you thank her?"].filter((one) => !one.includes("?")));
    expect(louStated(["has Avery paid, draft a text", "is it confirmed\nDraft a text", "Quand a-t-elle payé"])).toEqual(["Draft a text"]);
    expect(louStated(["And Avery paid? Draft a text."])).toEqual([" Draft a text."]);
    expect(louStated([])).toEqual([]);
  });

  it("takes nothing as said from a sentence that supposes, waits or asks to find out", () => {
    for (const one of [
      "Check if Avery has paid",
      "Check whether it is confirmed",
      "once Avery has paid, thank her",
      "When the visit is done, text Sam",
      "Until it is settled, hold the next visit",
      "Unless it is cancelled, we go",
      "Avery has paid yet",
      "so has Avery paid yet, draft a text",
      "Maybe it is paid",
      "Vérifie si Avery a payé",
      "Une fois que c'est payé, remercie-la",
      "Elle n'a pas encore payé",
    ]) {
      expect(louStated([one]), one).toEqual([]);
    }
    // The sentence beside it still counts.
    expect(louStated(["Check if Avery has paid. The visit is confirmed."])).toEqual([" The visit is confirmed."]);
  });

  it("reads a claim with whether it is said to be so or not", () => {
    const said = (text: string) => louClaims(text).map((claim) => `${claim.not ? "not " : ""}${claim.word}`);
    expect(said("Avery has paid.")).toEqual(["paid"]);
    for (const one of ["Avery has not paid.", "Avery hasn't paid", "Avery hasn’t paid", "It was never paid", "It has not yet been fully paid", "The request is unpaid", "It cannot be paid"]) {
      expect(said(one), one).toEqual(["not paid"]);
    }
    // Twice not is so again.
    expect(said("It is not unpaid")).toEqual(["paid"]);
    // "Not" reaches a few words in its own clause and no further, and "no" denies nothing.
    expect(said("Not to worry, you have paid")).toEqual(["paid"]);
    expect(said("That is not it, you paid")).toEqual(["paid"]);
    expect(said("It is not. You paid")).toEqual(["paid"]);
    expect(said("No rush it is paid")).toEqual(["paid"]);
    // Nobody and none deny, and so does a contraction typed without its apostrophe.
    for (const one of ["Nobody has paid", "None of it was paid", "Avery hasnt paid", "They didnt get paid"]) expect(said(one), one).toEqual(["not paid"]);
    expect(said("It is not a problem at all that you paid")).toEqual(["paid"]);
    expect(said("The visit is not confirmed (the bill is settled)")).toEqual(["not confirmed", "settled"]);
    // One way to write each: the word as typed is kept for telling Lou what to leave out.
    expect(louClaims("You owed us, it was canceled and completed")).toEqual([
      { word: "owe", typed: "owed", not: false },
      { word: "cancelled", typed: "canceled", not: false },
      { word: "complete", typed: "completed", not: false },
    ]);
    expect(said("Elle n'a pas payé")).toEqual(["not payé"]);
    expect(said("La facture n'est pas payée")).toEqual(["not payé"]);
    expect(said("La facture est impayée")).toEqual(["not payé"]);
    expect(said("C'est payé, merci")).toEqual(["payé"]);
    expect(said("Ce n'est jamais confirmé")).toEqual(["not confirmé"]);
    // "Ne" denies alone or joined to the next word, and "pas" and "jamais" where speech drops it.
    expect(said("Ce n'est plus confirmé")).toEqual(["not confirmé"]);
    expect(said("Elle ne l'a plus payé")).toEqual(["not payé"]);
    expect(said("C'est pas payé")).toEqual(["not payé"]);
    expect(said("C'est jamais confirmé")).toEqual(["not confirmé"]);
    expect(said("Nothing here stands for anything")).toEqual([]);
  });

  it("lets a light word after I take a draft, a list or a summary, and nothing Lou could be promising", () => {
    const promises = [
      "I'll make the call.",
      "I'll make the payment.",
      "I will get the message to them.",
      "I'll include it in the schedule.",
      "I can get them a quote.",
      "I'll get the draft to the customer.",
      "I can get a list of tasks to the crew.",
      "I'll adjust the schedule.",
      "I can write the customer.",
      "Je peux faire l'appel.",
      // And what the person or the crew will get or do is not Lou's to foretell.
      "You will get the payment.",
      "You'll get a text.",
      "We'll call them back.",
      "We will send it.",
      // An answer ends Lou's turn, so whatever it says it will do never happens.
      "I'll make a draft.",
      "I'll write them a message.",
      "I'll check with the crew.",
      "I will go to them.",
      "I will look it up.",
      "I shall list them.",
      "Je vais rédiger une réponse.",
    ];
    for (const one of promises) expect(louOwnWordsOutside(one), one).not.toEqual([]);
    expect(louOwnWordsOutside("I'll make the call.")).toEqual(["i'll", "make"]);
    expect(louOwnWordsOutside("You will get the payment.")).toEqual(["get"]);
    const offers = [
      "I can make a list.",
      "I can make a draft.",
      "Want me to make a draft?",
      "I can make it shorter.",
      "Would you like me to make a shorter version?",
      "Should I get a list of their tasks?",
      "I can get the list for you.",
      "I can include it in the draft.",
      "I can prepare a summary of the tasks.",
      "I can write a reply to the customer.",
      "I can adjust the wording.",
      "I can translate the text.",
      "I can make a list and check the tasks.",
      "I can't make the call, but I can draft a text.",
      "You can get the list from me.",
      "I can draft a reply and you can send it.",
      "I can make a list you can text to the crew.",
      "Je peux faire une liste.",
      "Je peux faire un résumé des tâches.",
    ];
    for (const one of offers) expect(louOwnWordsOutside(one), one).toEqual([]);
  });

  it("reads a long row of figures in the time its length takes", () => {
    const row = Array.from({ length: 200 }, () => "85").join(" + ");
    const started = performance.now();
    expect(louSums(row)).toEqual([]);
    expect(louIsSum(row)).toBe(false);
    expect(louSums(`${row} = 17000`).map((sum) => sum.right)).toEqual([true]);
    expect(louSums(`${row} = 17001`).map((sum) => sum.comes)).toEqual(["17000"]);
    expect(louSums(`85 +${" ".repeat(20_000)}85 ${"- ".repeat(5000)}`)).toEqual([]);
    expect(louSums(`${"(".repeat(2000)}85 + 85${" = ".repeat(2000)}${"1 2 ".repeat(2000)}`)).toEqual([]);
    expect(performance.now() - started).toBeLessThan(50);
  });
});

describe("where a sentence opens, in the word checks", () => {
  /** What it means, as it was first written: read from the start of the text for every word. */
  const MEANT = /(?:^|[.!?:\n]|^[-*•>]|\n[-*•>])\s*$/;
  const TEXTS = [
    "Avery called. Sam did not! Why? Here: Riley\nJo \t Lee, and  Max",
    "- Avery\n* Sam\n• Riley\n> Jo\n-Lee\n - Max - Ann * Bo > Cy",
    "*Avery -Sam >Riley •Jo",
    "  Avery",
    "\n\n Avery.\r\nSam.\u2028Riley:\u00A0Jo ;Lee ,Max",
    "a-b a - b a:b a : b a.b a . b a\n-\nb a\n- -b",
    "",
  ];

  it("is the same answer at every place of a text as reading it from its start", () => {
    for (const text of TEXTS) {
      for (let at = 0; at <= text.length; at += 1) {
        expect([text, at, louOpensSentence(text, at)]).toEqual([text, at, MEANT.test(text.slice(0, at))]);
      }
    }
  });

  it("reads a long text with nothing in it to find in a moment", () => {
    const started = performance.now();
    // Each word with a capital was once read from the start of the text: a quarter of a minute for this one.
    const text = "Ask Avery. Is Rue right? Yes: Sample Plumbing!\n- Maple Road\n".repeat(7200);
    expect(louWordProblems("lou", text, NOTHING_READ, { person: [], names: [] })).not.toEqual([]);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
