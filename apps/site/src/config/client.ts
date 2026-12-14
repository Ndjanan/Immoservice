/** Informations de l'agence affichées sur le site. À CONFIRMER : numéro, adresse, horaires, e-mail. */
export const client = {
  businessName: 'Immoservice',
  tagline: 'Logement et services techniques à Douala',
  description: 'Location de studios et appartements à Logpom et Logbessou. Électricité bâtiment, photovoltaïque et maintenance à Douala.',
  primaryColor: '#0F5C4A',   // barre du navigateur ; les couleurs sont dans packages/shared/src/theme.css
  websiteUrl: process.env.SITE_URL || 'http://localhost:4321',
  whatsappNumber: '237672682294', phoneDisplay: '+237 6 72 68 22 94',
  email: '', city: 'Douala', address: 'Douala, Cameroun', hours: 'Horaires à confirmer',
  logo: '',          // ex. '/logo.svg' (fichier dans apps/site/public/)
  demoNotice: true   // passer à false avant la mise en service
};
