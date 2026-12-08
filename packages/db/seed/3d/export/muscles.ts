// Grupos del atlas de tenset (public/models/atlas.json, regiones derivadas de BodyParts3D) → músculos de easyGym.
// Solo estos músculos tienen superficie en el cuerpo; "cuerpo_completo" y "cardio" no se pintan.

export const MESH_MUSCLES = [
  "pecho",
  "espalda",
  "hombros",
  "biceps",
  "triceps",
  "antebrazos",
  "abdomen",
  "gluteos",
  "cuadriceps",
  "isquiotibiales",
  "pantorrillas",
  "aductores",
] as const
export type MeshMuscle = (typeof MESH_MUSCLES)[number]

export const ATLAS_GROUP_TO_MUSCLE: Record<string, MeshMuscle> = {
  chest: "pecho",
  // serratus: sin equivalente en easyGym; pintarlo como pecho deja "dientes" bajo el pectoral que confunden
  front_delt: "hombros",
  side_delt: "hombros",
  rear_delt: "hombros",
  biceps: "biceps",
  triceps: "triceps",
  forearms: "antebrazos",
  upper_traps: "espalda",
  upper_back: "espalda",
  lats: "espalda",
  rotator_cuff: "espalda",
  lower_back: "espalda",
  abs: "abdomen",
  obliques: "abdomen",
  hip_flexors: "cuadriceps",
  glute_max: "gluteos",
  glute_med: "gluteos",
  quads: "cuadriceps",
  adductors: "aductores",
  hamstrings: "isquiotibiales",
  calves: "pantorrillas",
  tibialis: "pantorrillas",
}
