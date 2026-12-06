import { createGridCollection, createListCollection } from "@chakra-ui/react";
import { CITIES } from "./propertyOptions";

// Defined beside the other option data so the server can map slugs to names
// without importing this module's Chakra collections.
export const cities = CITIES;

export const neighborhoodsByCity: { [key: string]: string[] } = {
  kenitra: [
    "Ain Sebaa",
    "Al Alama",
    "Al Baladya",
    "alliance",
    "Al Maghrib Al Arabi",
    "Assam",
    "Autre secteur",
    "Bab Fès",
    "Bir Anzarane",
    "Bir Rami",
    "Bir Rami Est",
    "Bir Rami Industriel",
    "Bir Rami Ouest",
    "Centre",
    "Corcica",
    "Diour 10000",
    "Diour Sniak",
    "El Assam",
    "El Haddada",
    "El Haouzia",
    "El Ismailia",
    "El Menzah",
    "Fouarate",
    "Inara",
    "kasbat al mahdia",
    "Khabazat",
    "La Base",
    "La Cigogne",
    "La Cité",
    "La Ville Haute",
    "Maamora",
    "Mellah",
    "Mimosas",
    "Ouled Arfa",
    "Ouled M'Barek",
    "Ouled Oujih",
    "PAM",
    "Quartier Al Fath",
    "quartier golf",
    "Quartier Nahda",
    "Saknia",
    "Seyad",
    "Taïbia",
    "Val Fleury",
    "Village"
  ],
};

export const citiesCollection = createListCollection({
  items: cities.map((city) => ({ label: city.label, value: city.value }))
});

export function getNeighborhoodsCollection(cityValue: string) {
  const neighborhoods = neighborhoodsByCity[cityValue] || [];
  return neighborhoods.map((neighborhood) => ({
    label: neighborhood,
    value: neighborhood.toLowerCase().replace(/\s+/g, '_')
  }));
}