import { DatasheetDocument, SectionBlock } from '../types/datasheet';

/**
 * Computes the starting number for a section given its 0-based global index
 * across the entire datasheet (leftSections followed by rightSections).
 * Section 0 starts at 100 (100, 101, ...); subsequent sections start at 201, 301, 401...
 */
export function getSeriesStartForGlobalIndex(globalIdx: number): number {
  return globalIdx === 0 ? 100 : (globalIdx + 1) * 100 + 1;
}

/**
 * Returns the series label base (100, 200, 300, ...) for display badges.
 */
export function getSectionSeriesBase(
  doc: DatasheetDocument,
  column: 'left' | 'right',
  sectionIdx: number
): number {
  const globalIdx = column === 'left' ? sectionIdx : doc.leftSections.length + sectionIdx;
  return (globalIdx + 1) * 100;
}

/**
 * Computes the next ascending row number when appending a row to a section.
 */
export function getSectionNextRowNumber(
  doc: DatasheetDocument,
  column: 'left' | 'right',
  sectionIdx: number
): number {
  const sections = column === 'left' ? doc.leftSections : doc.rightSections;
  const sec = sections[sectionIdx];
  const globalIdx = column === 'left' ? sectionIdx : doc.leftSections.length + sectionIdx;
  const seriesStart = getSeriesStartForGlobalIndex(globalIdx);

  if (!sec) return seriesStart;

  const numericValues: number[] = [];
  if (sec.scenarios) {
    for (const sc of sec.scenarios) {
      const n = Number(sc.num);
      if (!Number.isNaN(n)) numericValues.push(n);
    }
  }
  for (const r of sec.rows) {
    const n = Number(r.num);
    if (!Number.isNaN(n)) numericValues.push(n);
  }

  if (numericValues.length === 0) return seriesStart;
  return Math.max(...numericValues) + 1;
}

/**
 * Renumbers all scenarios and rows across the entire datasheet (leftSections followed by rightSections)
 * so every section occupies its ascending series (100s, 200s, 300s, ...) in strict lowest-to-highest order.
 */
export function renumberDatasheetSections(doc: DatasheetDocument): DatasheetDocument {
  const allSections: SectionBlock[] = [...doc.leftSections, ...doc.rightSections];
  let lastAssigned = 99;

  const renumbered = allSections.map((sec, globalIdx): SectionBlock => {
    const seriesStart = getSeriesStartForGlobalIndex(globalIdx);
    let current = Math.max(seriesStart, lastAssigned + 1);

    const scenarios = sec.scenarios
      ? sec.scenarios.map((sc) => {
          const num = current++;
          lastAssigned = num;
          return { ...sc, num };
        })
      : undefined;

    const rows = sec.rows.map((row) => {
      const num = current++;
      lastAssigned = num;
      return { ...row, num };
    });

    return {
      ...sec,
      ...(scenarios ? { scenarios } : {}),
      rows,
    };
  });

  const leftCount = doc.leftSections.length;
  return {
    ...doc,
    leftSections: renumbered.slice(0, leftCount),
    rightSections: renumbered.slice(leftCount),
  };
}

/**
 * Moves a section within the same column (up/down or drag-and-drop) and renumbers the entire datasheet.
 */
export function moveSectionInColumn(
  doc: DatasheetDocument,
  column: 'left' | 'right',
  fromIndex: number,
  toIndex: number
): DatasheetDocument {
  const key = column === 'left' ? 'leftSections' : 'rightSections';
  const list = [...doc[key]];
  if (
    fromIndex < 0 ||
    fromIndex >= list.length ||
    toIndex < 0 ||
    toIndex >= list.length ||
    fromIndex === toIndex
  ) {
    return doc;
  }

  const [moved] = list.splice(fromIndex, 1);
  list.splice(toIndex, 0, moved);

  return renumberDatasheetSections({
    ...doc,
    [key]: list,
  });
}

/**
 * Moves a section from one column to the other (or reorders if same column) and renumbers the entire datasheet.
 */
export function moveSectionAcrossColumns(
  doc: DatasheetDocument,
  fromColumn: 'left' | 'right',
  fromIndex: number,
  toColumn: 'left' | 'right',
  toIndex?: number
): DatasheetDocument {
  if (fromColumn === toColumn) {
    const len = (fromColumn === 'left' ? doc.leftSections : doc.rightSections).length;
    const target = toIndex === undefined ? len - 1 : toIndex;
    return moveSectionInColumn(doc, fromColumn, fromIndex, target);
  }

  const sourceList = [...(fromColumn === 'left' ? doc.leftSections : doc.rightSections)];
  const targetList = [...(toColumn === 'left' ? doc.leftSections : doc.rightSections)];

  if (fromIndex < 0 || fromIndex >= sourceList.length) return doc;

  const [moved] = sourceList.splice(fromIndex, 1);
  const insertAt =
    toIndex === undefined ? targetList.length : Math.max(0, Math.min(targetList.length, toIndex));
  targetList.splice(insertAt, 0, moved);

  return renumberDatasheetSections({
    ...doc,
    leftSections: fromColumn === 'left' ? sourceList : targetList,
    rightSections: fromColumn === 'right' ? sourceList : targetList,
  });
}
