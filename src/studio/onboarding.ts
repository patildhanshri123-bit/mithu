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
    "तुझा वयोगट कोणता?",
    "तुम्हारी उम्र किस वर्ग में है?",
  ],
  ["What do you do?", "तू काय करतोस किंवा करतेस?", "आप क्या करते हैं?"],
  [
    "Why do you want to learn English?",
    "तुला इंग्रजी का शिकायचे आहे?",
    "आप अंग्रेज़ी क्यों सीखना चाहते हैं?",
  ],
  [
    "How comfortable are you speaking English? Say beginner, intermediate or advanced.",
    "इंग्रजी बोलणे किती सहज वाटते?",
    "अंग्रेज़ी बोलना कितना आसान लगता है?",
  ],
];
export function language(s: string): Language | undefined {
  if (/marathi|मराठी/i.test(s)) return "mr";
  if (/hindi|हिंदी/i.test(s)) return "hi";
  if (/english|इंग्रजी|अंग्रेज़ी/i.test(s)) return "en";
}
export interface Profile {
  language: Language;
  level: number;
  completed: number;
}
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
  if (/not |beginner|little|basic|nervous/i.test(s)) return 1;
  if (/advanced|fluent|very comfortable/i.test(s)) return 3;
  if (/intermediate|some|comfortable|okay/i.test(s)) return 2;
  return 1;
}
