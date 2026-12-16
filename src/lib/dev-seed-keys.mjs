import { readParticipantKeyFile } from "./participant-password-crypto.mjs";

// Memuat kunci sandi peserta dan kunci token untuk seeder data contoh.
// Pemanggil memberikan akar proyek (sama dengan yang dipakai aplikasi).
export async function loadDevSeedKeys(projectRoot) {
  const participantPath = process.env.NUSACBT_PARTICIPANT_KEY_FILE;
  const tokenPath = process.env.NUSACBT_EXAM_TOKEN_KEY_FILE;
  if (!participantPath || !tokenPath) {
    throw new Error("Data contoh butuh NUSACBT_PARTICIPANT_KEY_FILE dan NUSACBT_EXAM_TOKEN_KEY_FILE di server.");
  }
  const participantKey = await readParticipantKeyFile(participantPath, projectRoot);
  const tokenKey = await readParticipantKeyFile(tokenPath, projectRoot);
  if (Buffer.compare(participantKey, tokenKey) === 0) {
    participantKey.fill(0);
    tokenKey.fill(0);
    throw new Error("Kunci token harus berbeda dari kunci sandi peserta.");
  }
  return { participantKey, tokenKey };
}
