# Bulk-assign habits to a group

## Problem

Habits already support grouping (`HabitGroup`, `groupId` on `Habit`), but a habit is assigned to a group one at a time via the edit drawer (`HabitModal`). There's no way to select several existing habits and assign them to a group in one action.

## Scope

Adds a "select mode" to the Habits view's Today tab that lets the user multi-select habits and assign them all to one group (or clear their group) in a single action. Deleting/archiving habits in bulk is explicitly out of scope — this only changes group membership.

## Design

### UI (`src/components/HabitsView.tsx`)

- New state in `HabitsView`: `selecting: boolean`, `selectedIds: string[]`.
- A "Select" button in the header row (alongside Groups/Templates/New), shown when `tab === 'today'` and `activeAll.length > 0`. Toggles `selecting`; toggling off clears `selectedIds`.
- `HabitRow` gains optional props `selecting`, `selected`, `onToggleSelect`. When `selecting` is true:
  - The row's normal action buttons (done/rest/failed/edit or the counter button) are replaced with a checkbox.
  - Tapping anywhere on the row calls `onToggleSelect`.
- A sticky bar renders above the list (both the "due" and "others" sections) while `selecting` is true, styled like GTDView's bulk bar (`sticky top-0 z-20 rounded-2xl border ... shadow-xl`):
  - Label: "Selected: N" (`habits.selectedN`).
  - Cancel button — exits select mode, clears selection.
  - A `SelectMenu` control (options: "No group" + all `habitGroups`, same shape as the one in `HabitModal`) — disabled when `selectedIds.length === 0`. Choosing a value immediately calls the bulk-assign action and exits select mode.

This follows the existing multi-select precedent in `GTDView.tsx` (`selecting`/`selectedIds`/`toggleSelected`/sticky bulk bar) for UI consistency.

### Domain (`src/domain/habitGroups.ts`)

New pure function, alongside the existing `removeHabitGroup`:

```ts
function assignGroupToHabits(habits: Habit[], ids: string[], groupId?: string): Habit[] {
  const idSet = new Set(ids);
  return habits.map(h => idSet.has(h.id) ? { ...h, groupId } : h);
}
```

### Store (`src/store.ts`)

New action, same shape as `updateHabit`:

```ts
bulkSetHabitGroup: (ids: string[], groupId?: string) => void;
// impl: set(s => ({ habits: assignGroupToHabits(s.habits, ids, groupId) }))
```

### i18n

New keys added to all three dicts (`en`, `ru`, `ja`) in `src/i18n.ts`:
- `habits.select` — header button label ("Select").
- `habits.selectedN` — bulk bar label, interpolates `{n}` ("Selected: {n}").
- `habits.assignGroup` — placeholder/label for the bulk-bar group picker.

Reuses the existing `habits.noGroup` key for the "no group" option.

## Edge cases

- Empty selection: the group-assign control is disabled (`selectedIds.length === 0`), matching GTDView's `disabled={selectedCount === 0}` convention on bulk actions.
- Group deleted while its habits are selected: unaffected by this feature — already handled by the existing `removeHabitGroup` flow, which unsets `groupId` on the affected habits.
- No new persisted state: `selecting`/`selectedIds` are transient component state, reset when leaving select mode.

## Testing

- Unit test for `assignGroupToHabits` in `src/domain/habitGroups.test.ts`: assigns a group to a subset of habits, leaves the rest untouched, and covers clearing to `undefined` (bulk-ungroup).
- Manual verification in the running app (via the `run` skill): enter select mode, select habits from both the "due" and "others" sections, assign a group, confirm the assignment applied and select mode exited, and that the group filter chips / row group indicator reflect the change.
