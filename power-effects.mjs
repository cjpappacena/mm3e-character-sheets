// Core effects and default parameters from Green Ronin's 3e effects table.
// https://freeronin.com/3e_files/MNM3Epreview.pdf
const categories = {A:"attaque",C:"controle",D:"defense",G:"generaux",M:"mouvement",S:"sensoriels"};
const actions = {S:"simple",F:"libre",M:"mouvement",N:"aucune",R:"reaction"};
const ranges = {P:"personnelle",C:"contact",R:"distance",V:"perception",K:"rang"};
const durations = {I:"instantane",S:"prolonge",P:"permanent"};

const effects = [
  ["Affliction","ASCI",1,"Choose the conditions for each degree and the defense used to resist."],
  ["Burrowing","MFPS",1,"Move through solid material by tunneling."],
  ["Communication","SFKS",4,"Choose the medium for sending messages at a distance."],
  ["Comprehend","SNPP",2,"Choose what kinds of communication you can understand or use."],
  ["Concealment","SFPS",2,"Choose the senses that have trouble detecting you."],
  ["Create","CSRS",2,"Create solid objects whose size and durability depend on rank."],
  ["Damage","ASCI",1,"Inflict damage resisted by Toughness."],
  ["Deflect","DSRI",1,"Use a defense check to oppose attacks against a protected target."],
  ["Elongation","GFPS",1,"Stretch your body to reach farther."],
  ["Enhanced Trait","GFPS",null,"Choose the trait to enhance and use that trait’s point cost."],
  ["Environment","CSKS",null,"Choose an environmental effect and its cost per rank."],
  ["Extra Limbs","GNPP",1,"Gain additional limbs."],
  ["Feature","GNPP",1,"Define a minor capability with the GM."],
  ["Flight","MFPS",2,"Move through the air."],
  ["Growth","GFPS",2,"Increase size and adjust the affected traits."],
  ["Healing","GSCI",2,"Help a subject recover from injury."],
  ["Illusion","CSVS",null,"Choose the senses affected and use their cost per rank."],
  ["Immortality","DNPP",2,"Return after death, with the delay determined by rank."],
  ["Immunity","DNPP",1,"Choose the hazards or effects you can ignore."],
  ["Insubstantial","GFPS",5,"Choose the form and its interaction with physical objects."],
  ["Leaping","MFPI",1,"Increase the distance you can jump."],
  ["Luck Control","CRVI",3,"Choose how you can affect the use of luck."],
  ["Mind Reading","SSVS",2,"Probe a subject’s thoughts, resisted by Will."],
  ["Morph","GFPS",5,"Change your appearance within the chosen range of forms."],
  ["Move Object","CSRS",2,"Move objects or attempt to move a resisting target from a distance."],
  ["Movement","MFPS",2,"Choose a special way to move, such as wall-crawling."],
  ["Nullify","ASRI",1,"Choose a type of effect to counter."],
  ["Protection","DNPP",1,"Increase Toughness against damage."],
  ["Quickness","GFPS",1,"Complete routine tasks faster."],
  ["Regeneration","DNPP",1,"Recover from damage more quickly."],
  ["Remote Sensing","SFKS",null,"Choose the senses used remotely and use their cost per rank."],
  ["Senses","SNPP",1,"Choose new or enhanced senses."],
  ["Shrinking","GFPS",2,"Reduce size and adjust the affected traits."],
  ["Speed","MFPS",1,"Move faster on the ground."],
  ["Summon","CSCS",2,"Bring a creature or construct under your control."],
  ["Swimming","MFPS",1,"Move faster in water."],
  ["Teleport","MMKI",2,"Move directly to a destination within range."],
  ["Transform","CSCS",null,"Define what objects can change and what they can become, then set the cost."],
  ["Variable","GSPS",7,"Define a theme and scope for reassigning points among traits."],
  ["Weaken","ASCI",1,"Choose the affected trait and how the target resists the temporary reduction."]
];

export const POWER_EFFECTS = effects.map(([name,parameters,cost,summary]) => {
  const [category,action,range,duration] = parameters;
  return {name,type:categories[category],action:actions[action],range:ranges[range],duration:durations[duration],cost,summary};
});
