import { SectionBlock, SectionGroup } from '../types/datasheet';

export interface SectionColorTheme {
  group: SectionGroup;
  label: string;
  hex: string;
  rgb: readonly [number, number, number];
  dotHex: string;
}

/**
 * Paleta pastel muy clara para diferenciar semánticamente los encabezados de secciones:
 * - Instalación / Proceso / Línea -> Azul cielo pastel muy claro
 * - Instrumento / Sensor / Transmisor -> Verde menta pastel muy claro
 * - Dispositivos extra (actuador, posicionador, switches, solenoide, accesorios) -> Durazno pastel muy claro
 */
export const SECTION_GROUP_THEMES: Record<SectionGroup, SectionColorTheme> = {
  installation: {
    group: 'installation',
    label: 'Instalación',
    hex: '#E8F3FC',
    rgb: [232, 243, 252],
    dotHex: '#60A5FA',
  },
  instrument: {
    group: 'instrument',
    label: 'Instrumento',
    hex: '#E9F5EC',
    rgb: [233, 245, 236],
    dotHex: '#34D399',
  },
  accessories: {
    group: 'accessories',
    label: 'Dispositivos Extra',
    hex: '#FDF0E4',
    rgb: [253, 240, 228],
    dotHex: '#FB923C',
  },
};

export const VALID_SECTION_GROUPS: SectionGroup[] = ['installation', 'instrument', 'accessories'];

const EXTRA_KEYWORDS = [
  'ACTUATOR',
  'ACTUADOR',
  'POSITIONER',
  'POSICIONADOR',
  'SOLENOID',
  'SOLENOIDE',
  'SWITCH',
  'FINALES',
  'ACCESSOR',
  'ACCESORIO',
  'MANIFOLD',
  'BOOSTER',
  'EXTRA',
  'COMPLEMENT',
];

const INSTALLATION_KEYWORDS = [
  'GENERAL',
  'CONDITION',
  'CONDICION',
  'OPERAT',
  'PROCESO',
  'PROCESS',
  'FLOW DATA',
  'CAUDAL',
  'LINE',
  'LINEA',
  'PIPE',
  'TUBERIA',
  'INSTALL',
  'INSTALACION',
  'MONTAJE',
  'SITE',
  'PLANTA',
  'AMBIENT',
  'STANDARD',
  'APPROVAL',
  'CERTIFIC',
  'NORMA',
];

const INSTRUMENT_KEYWORDS = [
  'BODY',
  'CUERPO',
  'TRIM',
  'VALVE',
  'VALVULA',
  'SENSOR',
  'METER',
  'TUBE',
  'TUBO',
  'TRANSMITTER',
  'TRANSMISOR',
  'CONVERTER',
  'CONVERTIDOR',
  'THERMOWELL',
  'TERMOPOZO',
  'RTD',
  'CELL',
  'CELDA',
  'ELEMENT',
  'DETECTOR',
  'MEDIDOR',
  'INSTRUMENT',
];

function normalizeKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

export function inferSectionGroup(section: Pick<SectionBlock, 'id' | 'name' | 'group' | 'isScenarioTable'>): SectionGroup {
  if (section.group && VALID_SECTION_GROUPS.includes(section.group)) {
    return section.group;
  }

  const text = normalizeKey(`${section.id || ''} ${section.name || ''}`);

  if (EXTRA_KEYWORDS.some((kw) => text.includes(kw))) {
    return 'accessories';
  }
  if (section.isScenarioTable || INSTALLATION_KEYWORDS.some((kw) => text.includes(kw))) {
    return 'installation';
  }
  if (INSTRUMENT_KEYWORDS.some((kw) => text.includes(kw))) {
    return 'instrument';
  }
  return 'instrument';
}

export function getSectionTheme(section: Pick<SectionBlock, 'id' | 'name' | 'group' | 'isScenarioTable'>): SectionColorTheme {
  return SECTION_GROUP_THEMES[inferSectionGroup(section)];
}
