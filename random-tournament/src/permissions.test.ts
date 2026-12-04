import { describe, expect, it } from "vitest";
import { canView, isOrganizer, roleLabel, type Access } from "./permissions";

const base: Access = { userRole: "USER", userId: "u1", ownerId: "o1", member: null };

describe("permissions", () => {
  it("un inconnu ne voit rien", () => {
    expect(canView(base)).toBe(false);
    expect(isOrganizer(base)).toBe(false);
  });
  it("le propriétaire organise", () => {
    const a = { ...base, userId: "o1" };
    expect(isOrganizer(a)).toBe(true);
    expect(roleLabel(a)).toBe("ORGANIZER");
  });
  it("un participant ou spectateur voit sans organiser", () => {
    for (const member of ["PARTICIPANT", "SPECTATOR"] as const) {
      const a = { ...base, member };
      expect(canView(a)).toBe(true);
      expect(isOrganizer(a)).toBe(false);
    }
  });
  it("un organisateur invité organise", () => {
    expect(isOrganizer({ ...base, member: "ORGANIZER" })).toBe(true);
  });
  it("le super admin voit sans organiser", () => {
    const a = { ...base, userRole: "SUPER_ADMIN" as const };
    expect(canView(a)).toBe(true);
    expect(isOrganizer(a)).toBe(false);
    expect(roleLabel(a)).toBe("ADMIN");
  });
});
