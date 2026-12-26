/** Everyday words that lean towards one part of life. For a guess at a domain, when nothing else on the map fits. */
export const AREA_WORDS = Object.fromEntries(Object.entries({
  self: 'journal therapy therapist habit mindset confidence values reflection coach boundaries',
  health: 'doctor clinic hospital symptom medicine prescription dentist physio workout exercise gym running marathon yoga sleep diet nutrition calorie protein injury pain vaccine insurance knee stretch swimming cycling',
  home: 'kitchen bathroom bedroom garden plumber electrician furniture sofa paint renovation mortgage landlord lease laundry cleaning appliance roof boiler heating recipe grocery dishwasher floor shelf',
  work: 'client invoice contract deadline proposal hire salary manager office supplier vendor customer agenda quarterly spreadsheet payroll stakeholder tender quote shipment marketing revenue staff',
  money: 'bank account savings budget tax investment pension loan credit debt dividend mortgage expense refund balance payment interest',
  relationships: 'mom dad mother father parent sister brother wife husband partner friend daughter son wedding anniversary birthday family grandmother grandfather',
  fun: 'game movie film series concert festival match score league travel flight hotel beach hiking puzzle episode trailer playlist',
  creativity: 'drawing painting sketch poem novel photography guitar piano song melody chord watercolor design knitting pottery ceramics choir recording lyrics',
  spirit: 'meditation prayer church temple faith ritual gratitude mindfulness retreat scripture soul sermon',
  purpose: 'volunteer charity nonprofit donate community mission legacy cause mentor climate',
}).map(([k, v]) => [k, v.split(' ')]));
