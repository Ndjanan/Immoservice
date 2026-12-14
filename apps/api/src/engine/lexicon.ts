/** Intentions reconnues, sur du texte normalisé (voir text.normalize). Ordre = priorité. */
export type Intent = "stop" | "optin" | "handover" | "cancel_appointment" | "reschedule_appointment" | "hours" | "address" | "payment_info" | "price_question" | "search" | "thanks" | "menu" | "greeting";

const RULES: [Intent, RegExp[]][] = [
  // STOP : obligation Meta
  ["stop", [
    /^(stop|arret|arreter|arrete|desabonner|desabonne|desinscrire|desinscris|unsubscribe)\b[\s!.]*$/,
    /^(stop|arretez?)\s+(les\s+)?(messages?|sms|notifications?|tout)\b/,
    /\b(ne\s+m'?envoyez?\s+plus|plus\s+de\s+messages?|arretez?\s+de\s+m'?ecrire|ne\s+m'?ecrivez?\s+plus)\b/
  ]],
  ["optin", [/^(start|reprendre|reabonner|reabonne|me\s+reinscrire|reinscription|subscribe|oui\s+je\s+veux\s+recevoir)\b[\s!.]*$/]],
  ["handover", [
    /\b(parler|discuter|echanger|causer|joindre|contacter)\s+(a|avec|au|aux)?\s*(un\s+|une\s+|le\s+|la\s+|l')?(humain|personne|vrai|patron|patronne|gerant|gerante|responsable|conseiller|conseillere|proprietaire|agent|quelqu'?un)/,
    /\b(patron|patronne|gerant|gerante|responsable|conseiller|conseillere|proprietaire)\s*[!?.]*$/,
    /^(humain|agent|operateur|operatrice|human)\s*[!?.]*$/,
    /\b(i\s+wan\s+talk|i\s+want\s+talk)\s+(to|with)?\s*(somebody|someone|person|owner|oga|madam|boss)/,
    /\b(call|appelle|appelez)\s+(moi\s+)?(le\s+)?(patron|boss|oga|agent)\b/
  ]],
  ["cancel_appointment", [/\b(annul\w*|supprim\w*|enlev\w*)\b.{0,25}\b(rdv|rendez-?vous|reservation|creneau)/, /\b(rdv|rendez-?vous|reservation)\b.{0,25}\b(annul\w*|supprim\w*)/]],
  ["reschedule_appointment", [/\b(report\w*|decal\w*|deplac\w*|change\w*|modifi\w*)\b.{0,25}\b(rdv|rendez-?vous|reservation|creneau)/, /\b(rdv|rendez-?vous|reservation)\b.{0,25}\b(report\w*|decal\w*|deplac\w*|change\w*|modifi\w*)/]],
  ["hours", [/\b(horaires?|heures?\s+d'?ouverture|ouvert|ouverts|ferme|fermes|fermeture|vous\s+ouvrez|jusqu'?a\s+quelle\s+heure|a\s+quelle\s+heure\s+(vous\s+)?(ouvr|ferm)\w*)\b/, /\b(ouvrez|fermez|ouvre|ferme)\b/]],
  ["address", [/\bc'?est\s+ou\b/, /\b(adresse|localisation|situe\w*|ou\s+(est|etes|se\s+trouve)|ou\s+vous\s+(etes|trouvez)|comment\s+(venir|arriver|vous\s+trouver))\b/]],
  ["payment_info", [/\b(comment\s+(payer|regler|je\s+paie|on\s+paie)|moyens?\s+de\s+paiement|paiement|payer|orange\s+money|momo|mobile\s+money)\b/]],
  ["price_question", [/\b(combien|quel\s+(est\s+le\s+)?prix|le\s+prix|prix\s+de|tarif\w*|how\s+much)\b/]],
  ["search", [/\b(cherche|recherche|besoin\s+d'?un|conseil\w*|recommand\w*|propose\w*)\b/]],
  ["thanks", [/^(merci|merci\s+beaucoup|merci\s+bien|thanks?|thank\s+you|c'?est\s+gentil|parfait|super|ok\s+merci)\b[\s!.]*(\w+\s*){0,3}$/]],
  ["menu", [/^(menu|aide|help|options?|accueil|retour|recommencer|debut|\?+)\s*[!.]*$/]],
  ["greeting", [/^(bonjour|bonsoir|salut|cc|coucou|hello|hi|hey|yo|bjr|bsr|slt|allo|alo|how\s+far|ca\s+va|cava|on\s+dit\s+quoi|comment\s+(allez|vas)-?(vous|tu)|mbolo|salam)\b[\s!,.?]*(\w+\s*){0,4}$/]]
];

export function matchIntent(normalizedText: string): Intent | null {
  for (const [intent, patterns] of RULES) if (patterns.some((re) => re.test(normalizedText))) return intent;
  return null;
}
