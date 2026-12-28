import { describe, it, expect } from 'vitest';
import { r2Keys, keyExtFromName } from '../../../server/lib/r2-keys';

describe('r2Keys', () => {
  const t = 'TEN', i = 'INSP', m = 'MED';
  it('inspection-scoped keys', () => {
    expect(r2Keys.inspectionPhoto(t, i, m, 'jpg')).toBe('TEN/inspections/INSP/photos/MED.jpg');
    expect(r2Keys.inspectionPhotoAnnotated(t, i, m)).toBe('TEN/inspections/INSP/photos/MED.annotated.png');
    expect(r2Keys.inspectionPhotoCropped(t, i, m)).toBe('TEN/inspections/INSP/photos/MED.cropped.jpg');
    expect(r2Keys.inspectionVideo(t, i, m, 'mp4')).toBe('TEN/inspections/INSP/videos/MED.mp4');
    expect(r2Keys.inspectionVideoPoster(t, i, m)).toBe('TEN/inspections/INSP/videos/MED.poster.jpg');
    expect(r2Keys.inspectionCover(t, i, m)).toBe('TEN/inspections/INSP/cover/MED.jpg');
    expect(r2Keys.inspectionDocument(t, i, 'D', 'a.pdf')).toBe('TEN/inspections/INSP/documents/D-a.pdf');
    expect(r2Keys.agreementFile(t, i, 'ENV', 'signed.pdf')).toBe('TEN/inspections/INSP/agreements/ENV/signed.pdf');
  });
  it('tenant/user scoped keys', () => {
    expect(r2Keys.brandingLogo(t, m, 'png')).toBe('TEN/branding/logo-MED.png');
    expect(r2Keys.inspectorPhoto(t, 'U', 'jpg')).toBe('TEN/inspector-photos/U.jpg');
    expect(r2Keys.inspectorPhotoServe(t, 'U.jpg')).toBe('TEN/inspector-photos/U.jpg');
    expect(r2Keys.messageAttachment(t, 'MSG', 'ATT', 'png')).toBe('TEN/messages/MSG/ATT.png');
    expect(r2Keys.migrationSource(t, 'BAT', 'csv')).toBe('TEN/migrations/BAT/source.csv');
  });
});

describe('keyExtFromName', () => {
  it('keeps a plain extension, lowercased', () => {
    expect(keyExtFromName('IMG_0001.JPG')).toBe('jpg');
    expect(keyExtFromName('scan.final.heic')).toBe('heic');
  });
  it('falls back to bin for anything a key must not carry', () => {
    expect(keyExtFromName('noext')).toBe('bin');
    expect(keyExtFromName('a.jpg/../../other')).toBe('bin');
    expect(keyExtFromName('a.jp?g')).toBe('bin');
    expect(keyExtFromName('a.' + 'x'.repeat(11))).toBe('bin');
    expect(keyExtFromName('trailingdot.')).toBe('bin');
  });
  it('so an uploaded name cannot leave the photo key shape', () => {
    const key = r2Keys.inspectionPhoto('TEN', 'INSP', 'MED', keyExtFromName('x.png/evil'));
    expect(key).toBe('TEN/inspections/INSP/photos/MED.bin');
  });
});
