// Label identitas aplikasi untuk header: "Nama Aplikasi · Nama Sekolah".
// Jika nama sekolah kosong, keterangan aplikasi dipakai sebagai gantinya.
export function appIdentityLabel({ appName, schoolName, appDescription }) {
  const name = String(appName ?? "").trim() || "NusaCBT";
  const detail = String(schoolName ?? "").trim() || String(appDescription ?? "").trim();
  return detail ? `${name} · ${detail}` : name;
}
