/** The sample business anybody can press around in (D340). */
import type { Translated } from "../translated";

export const tryEn = {
  sample: "This is a sample business. Nothing is sent.",
  signUp: "Get your number",
  notHere: "This works once you sign up, not in the sample.",
  pageNotHere: "This page isn't in the sample",
  pageNotHereBody: "You get it when you sign up.",
};

export const tryFr: Translated<typeof tryEn> = {
  sample: "Ceci est une entreprise fictive. Rien n'est envoyé.",
  signUp: "Obtenez votre numéro",
  notHere: "Cela fonctionne après l'inscription, pas dans l'exemple.",
  pageNotHere: "Cette page n'est pas dans l'exemple",
  pageNotHereBody: "Vous l'aurez après l'inscription.",
};
