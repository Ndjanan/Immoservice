import { client } from '../config/client';
export const waLink = (msg: string) => `https://wa.me/${client.whatsappNumber}?text=${encodeURIComponent(msg)}`;
export const visitMessage = (ref: string) => `Bonjour, je viens du site. Je m'intéresse au bien ${ref}.`;
export const serviceMessage = (ref: string) => `Bonjour, je viens du site. Je souhaite une intervention ${ref}.`;
export const abs = (path: string) => new URL(path, client.websiteUrl).href;
