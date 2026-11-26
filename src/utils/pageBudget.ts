import { DatasheetDocument, ValidationResult } from '../types/datasheet';

// Standardized fixed row pitch in mm across all datasheets
const STANDARD_MM_PER_ROW = 5.6;

/**
 * Validates whether the datasheet strictly fits onto a single A4 page.
 * A4 Height = 297mm
 * Margins top/bottom = 6.5mm * 2 = 13mm
 * Usable height = 284mm
 * Header table height = 35mm
 * Notes container = 23mm
 * Usable column height = 226mm
 */
export function validateDatasheetFit(doc: DatasheetDocument): ValidationResult {
  // Count equivalent rows in left column
  let leftRowUnits = 0;
  for (const sec of doc.leftSections) {
    if (sec.isScenarioTable && sec.scenarios && sec.scenarios.length > 0) {
      leftRowUnits += 1; // Scenario header row (Min / Norm / Max)
      leftRowUnits += sec.scenarios.length;
    }
    leftRowUnits += sec.rows.length;
  }

  // Count equivalent rows in right column
  let rightRowUnits = 0;
  for (const sec of doc.rightSections) {
    if (sec.isScenarioTable && sec.scenarios && sec.scenarios.length > 0) {
      rightRowUnits += 1;
      rightRowUnits += sec.scenarios.length;
    }
    rightRowUnits += sec.rows.length;
  }

  const maxColumnRows = Math.max(leftRowUnits, rightRowUnits);

  // Notes block is fixed (23mm), header ~ 35mm (bottom approvals block removed)
  const notesHeightMm = 23.0;
  const mmPerRow = STANDARD_MM_PER_ROW;
  const headerHeightMm = 35.0;
  const approvalsHeightMm = 0;
  const columnsHeightMm = maxColumnRows * mmPerRow;
  const totalEstimatedHeightMm = 13 + headerHeightMm + columnsHeightMm + notesHeightMm + approvalsHeightMm;
  const maxPageHeightMm = 297; // A4 standard

  const percentUtilized = Math.round((totalEstimatedHeightMm / maxPageHeightMm) * 100);

  let status: 'safe' | 'warning' | 'overflow' = 'safe';
  let message = 'El datasheet entra perfectamente en 1 página A4.';

  if (totalEstimatedHeightMm > maxPageHeightMm) {
    status = 'overflow';
    message = `Atención: Se superó la altura de 1 página A4 (${totalEstimatedHeightMm.toFixed(0)}mm / ${maxPageHeightMm}mm). Reduce filas o activa modo Ultra-Compact.`;
  } else if (percentUtilized > 94) {
    status = 'warning';
    message = `Cerca del límite de 1 página (${percentUtilized}% utilizado). Espacio muy ajustado.`;
  }

  return {
    valid: status !== 'overflow',
    totalLeftRows: Math.round(leftRowUnits),
    totalRightRows: Math.round(rightRowUnits),
    maxRecommendedRows: 38,
    estimatedHeightMm: Math.round(totalEstimatedHeightMm),
    maxPageHeightMm,
    percentUtilized,
    status,
    message,
  };
}
