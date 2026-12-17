export type Language = "mr" | "hi" | "en";
export const questions = [
  [
    "Which language would you prefer? Marathi, Hindi or English?",
    "भाषा निवडा",
    "भाषा चुनें",
  ],
  [
    "What nickname should I use?",
    "तुला कोणत्या नावाने हाक मारू?",
    "मैं तुम्हें किस नाम से बुलाऊँ?",
  ],
  [
    "Are you a child, teen or adult?",
    "तुझा वयोगट कोणता? लहान मूल, किशोर की प्रौढ?",
    "तुम किस उम्र के हो? बच्चे, किशोर या वयस्क?",
  ],
  ["What do you do?", "तू काय करतोस किंवा करतेस?", "आप क्या करते हैं?"],
  [
    "Why do you want to learn English?",
    "तुला इंग्रजी का शिकायचे आहे?",
    "आप अंग्रेज़ी क्यों सीखना चाहते हैं?",
  ],
  [
    "How comfortable are you speaking English? Say beginner, intermediate or advanced.",
    "इंग्रजी बोलणे किती सहज वाटते? नवशिक्या, मध्यम किंवा प्रगत निवड.",
    "अंग्रेज़ी बोलना कितना आसान लगता है? शुरुआती, मध्यम या उन्नत चुनें।",
  ],
];
export function language(s: string): Language | undefined {
  // Ask again if the recognizer returned several choices or a rejection.
  const choices: Language[] = [];
  if (/\bmarathi\b|मराठी/i.test(s)) choices.push("mr");
  if (/\bhindi\b|हिंदी|हिन्दी/i.test(s)) choices.push("hi");
  if (/\benglish\b|इंग्रजी|अंग्रेज़ी|अंग्रेजी|इंग्लिश/i.test(s)) choices.push("en");
  if (choices.length === 1 && !/\b(?:not|no|don't)\b|नको|नहीं/i.test(s))
    return choices[0];
}
import type { Profile } from "./progress.ts";
export interface Account {
  login(method: "google" | "email"): Promise<string>;
  logout(): Promise<void>;
}
export interface Profiles {
  read(id: string): Promise<Profile | null>;
  save(id: string, data: Profile): Promise<void>;
}
export interface Placement {
  estimate(answers: readonly string[]): number;
}
export function placement(s: string) {
  if (
    /not |beginner|little|basic|nervous|शुरुआत|नवीन|नवशिक|थोड|थोड़|बिगिनर/i.test(s)
  )
    return 1;
  if (/advanced|fluent|very comfortable|प्रगत|उन्नत|धाराप्रवाह|एडवांस/i.test(s))
    return 3;
  if (/intermediate|some|comfortable|okay|मध्यम|इंटरमीडिएट/i.test(s)) return 2;
  return 1;
}
