/**
 * The FM person id a facepack image's file name carries, or null.
 *
 * Classic packs name each face by its id ("12093350.png"); some use
 * "face_<id>" / "player_<id>"; club packs (MHFC_FM26, HBS_FM26 …) put a
 * prefix in front: "mhfc_face_12093350.png". A Windows copy suffix
 * (" (1)") is ignored. Same rules as
 * scripts/upload_facepack.{ps1,py}.
 */
export function facepackFileId(fileName: string): number | null {
  // A Windows copy ("2000350338 (1).png") reads as the original's id.
  const stem = fileName.replace(/\.[^.]+$/, '').replace(/\s*\(\d+\)$/, '').trim();
  const m = /^(\d+)$/.exec(stem) ?? /(?:^|[_\-\s])(?:face|player)[_\-](\d+)$/i.exec(stem);
  if (!m) return null;
  const id = Number(m[1]);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
