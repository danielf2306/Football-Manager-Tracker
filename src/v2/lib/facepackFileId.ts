/**
 * The FM person id a facepack image's file name carries, or null.
 *
 * Classic packs name each face by its id ("12093350.png"); some use
 * "face_<id>" / "player_<id>"; club packs (MHFC_FM26, HBS_FM26 …) put a
 * prefix in front: "mhfc_face_12093350.png". Same rules as
 * scripts/upload_facepack.{ps1,py}.
 */
export function facepackFileId(fileName: string): number | null {
  const stem = fileName.replace(/\.[^.]+$/, '').trim();
  const m = /^(\d+)$/.exec(stem) ?? /(?:^|[_\-\s])(?:face|player)[_\-](\d+)$/i.exec(stem);
  if (!m) return null;
  const id = Number(m[1]);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
