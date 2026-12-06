import { isEmptyRepairPlan, planRepair, repairMessage } from '../repair';

describe('planRepair', () => {
  it('returns an empty plan for clean data', () => {
    const plan = planRepair({ binderNames: [{ id: 'b1', name: 'Main 🔥' }] });
    expect(isEmptyRepairPlan(plan)).toBe(true);
  });

  it('cleans binder names with hidden characters, and names an emptied one Binder', () => {
    const plan = planRepair({
      binderNames: [
        { id: 'ok', name: '  Spaces are fine  ' },
        { id: 'bidi', name: 'abc‮gpj.exe' },
        { id: 'nl', name: ' Line\nbreak ' },
        { id: 'only', name: '\u0000‮\u0007' },
      ],
    });
    expect(plan.renames).toEqual([
      { binderId: 'bidi', name: 'abcgpj.exe' },
      { binderId: 'nl', name: 'Linebreak' },
      { binderId: 'only', name: 'Binder' },
    ]);
    expect(isEmptyRepairPlan(plan)).toBe(false);
  });

  it('is idempotent: applying the renames gives names that need no repair', () => {
    const binderNames = [{ id: 'b1', name: 'Bad\u0007' }];
    const plan = planRepair({ binderNames });
    const renamed = new Map(plan.renames.map((r) => [r.binderId, r.name]));
    const again = planRepair({
      binderNames: binderNames.map((b) => ({ ...b, name: renamed.get(b.id) ?? b.name })),
    });
    expect(isEmptyRepairPlan(again)).toBe(true);
  });
});

describe('repairMessage', () => {
  it('is null when nothing was repaired', () => {
    expect(repairMessage({ namesCleaned: 0 })).toBeNull();
  });

  it('uses singular wording for one name', () => {
    expect(repairMessage({ namesCleaned: 1 })).toBe(
      "Some data was adjusted to fit the app's limits: 1 binder name had hidden characters removed.",
    );
  });

  it('uses plural wording for several names', () => {
    expect(repairMessage({ namesCleaned: 2 })).toBe(
      "Some data was adjusted to fit the app's limits: 2 binder names had hidden characters removed.",
    );
  });
});
