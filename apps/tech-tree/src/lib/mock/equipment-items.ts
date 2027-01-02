// The invented equipment behind browser mode and the browser journeys: at least two items of
// every category. None of it is game data: names and numbers are made up. Column and facet keys,
// labels and units are the backend's (crates/ti-data/src/equipment), but not all of its columns.
import type { EntityKey, EntityRef } from '../api.ts';
import type {
	EquipmentCategory,
	EquipmentCell,
	EquipmentColumn,
	EquipmentFacetValue,
	EquipmentUnlock
} from '../equipment.ts';

// ---- research ----

// The research of the scripted campaigns (e2e/scenario/research.ts has the same keys and costs).
export const SURVEY = 'TITechTemplate:E2eSurvey';
export const PLASMA = 'TITechTemplate:E2ePlasma';
export const LASER = 'TITechTemplate:E2eLaser';
export const LOGISTICS = 'TITechTemplate:E2eLogistics';
/** Needs Plasma or Laser. */
export const TORCH = 'TIProjectTemplate:Project_E2eTorch';
export const RING = 'TIProjectTemplate:Project_E2eRing';
/** A spoiler, and handed out by the game: no campaign can research it. */
export const HUSH = 'TIProjectTemplate:Project_E2eHush';

type Named = Pick<EntityRef, 'category'> & { en: string; de: string; cost: number };

const RESEARCH: Record<EntityKey, Named> = {
	[SURVEY]: {
		en: 'Example Survey',
		de: 'Beispielvermessung',
		category: 'SpaceScience',
		cost: 100
	},
	[PLASMA]: { en: 'Example Plasma', de: 'Beispielplasma', category: 'Energy', cost: 400 },
	[LASER]: { en: 'Example Laser', de: 'Beispiellaser', category: 'MilitaryScience', cost: 600 },
	[LOGISTICS]: {
		en: 'Example Logistics',
		de: 'Beispiellogistik',
		category: 'Materials',
		cost: 300
	},
	[TORCH]: { en: 'Example Torch', de: 'Beispielfackel', category: 'Energy', cost: 1000 },
	[RING]: {
		en: 'Example Ring',
		de: 'Beispielringstation mit geschlossenem Lebenserhaltungssystem und Teilchenstrahlungsabschirmung',
		category: 'SpaceScience',
		cost: 500
	},
	[HUSH]: { en: 'Example Hush', de: 'Beispielstille', category: 'Xenology', cost: 0 }
};

export const costOf = (key: EntityKey) => RESEARCH[key].cost;

export function researchRef(key: EntityKey, lang: string): EntityRef {
	const [template, dataName] = key.split(':');
	const { category, ...names } = RESEARCH[key];
	return {
		spoiler: key === HUSH,
		key,
		template,
		dataName,
		name: names[lang === 'de' ? 'de' : 'en'],
		kind: template === 'TITechTemplate' ? 'tech' : 'project',
		subtype: null,
		category,
		icon: null
	};
}

// ---- items ----

type ItemUnlock =
	| { kind: 'route'; project: typeof TORCH | typeof RING }
	| { kind: 'unavailable'; project: typeof HUSH | null; reason: 'notResearchable' }
	| { kind: 'unavailable'; project: null; reason: 'otherFaction' | 'otherSide' }
	| Extract<EquipmentUnlock, { kind: 'starting' | 'notBuildable' | 'unknown' }>;

export interface Item {
	key: EntityKey;
	/** A drive's has no thruster count. */
	name: string;
	/** Hidden by the spoiler setting. */
	spoiler: boolean;
	unlock: ItemUnlock;
	facets: EquipmentFacetValue[];
	cells: EquipmentCell[];
	variants: { thrusters: number; key: EntityKey; cells: EquipmentCell[] }[];
	upgradesFrom: EntityKey | null;
	/** Drives: the class of power plant asked for, and those that fit (null: demand unknown). */
	plant: { class: string; label: string; keys: EntityKey[] | null } | null;
}

export interface Table {
	columns: EquipmentColumn[];
	/** In the game's order. */
	items: Item[];
}

const STARTING: ItemUnlock = { kind: 'starting' };
const BY_TORCH: ItemUnlock = { kind: 'route', project: TORCH };
const BY_RING: ItemUnlock = { kind: 'route', project: RING };
const BY_HUSH: ItemUnlock = { kind: 'unavailable', project: HUSH, reason: 'notResearchable' };

const column = (
	key: string,
	label: string,
	unit: EquipmentColumn['unit'],
	symbol: string,
	better: EquipmentColumn['better'],
	note: string | null = null
): EquipmentColumn => ({ key, label, unit, symbol, better, note });

const facet = (facet: string, value: string, label: string): EquipmentFacetValue => ({
	facet,
	value,
	label
});

const item = (
	key: EntityKey,
	name: string,
	unlock: ItemUnlock,
	facets: EquipmentFacetValue[],
	cells: EquipmentCell[],
	more: Partial<Item> = {}
): Item => ({
	key,
	name,
	spoiler: false,
	unlock,
	facets,
	cells,
	variants: [],
	upgradesFrom: null,
	plant: null,
	...more
});

const crew = column('crew', 'Crew', 'none', '', 'neutral');
const efficiency = column('efficiency', 'Efficiency', 'fraction', '', 'higher');

// ---- drives and what runs them ----

const plantKey = (name: string) => `TIPowerPlantTemplate:E2e${name}`;

const REQUIREMENTS = {
	any: {
		class: 'E2eAny',
		label: 'Any example plant',
		keys: [plantKey('Starter'), plantKey('Ring')]
	},
	// Only the Ring project and a hidden one lead to a fitting plant.
	fusion: {
		class: 'E2eFusion',
		label: 'Example fusion plant',
		keys: [plantKey('Ring'), plantKey('Hush')]
	},
	// The drive's demand is not known.
	unclear: { class: 'E2eFusion', label: 'Example fusion plant', keys: null }
};

/** A drive; thrust (N) and power (GW) are per thruster. */
function drive(
	name: string,
	title: string,
	unlock: ItemUnlock,
	spec: {
		class: 'Chemical' | 'Torch' | 'Exotic';
		propellant: 'Water' | 'Hydrogen';
		plant: keyof typeof REQUIREMENTS;
		thrusters: number[];
		thrust: number;
		velocity: EquipmentCell;
		power: EquipmentCell;
		efficiency: EquipmentCell;
	},
	more: Partial<Item> = {}
): Item {
	const plant = REQUIREMENTS[spec.plant];
	const variants = spec.thrusters.map((n) => ({
		thrusters: n,
		key: `TIDriveTemplate:E2e${name}x${n}`,
		cells: [
			spec.thrust * n,
			spec.velocity,
			typeof spec.power === 'number' ? spec.power * n : spec.power,
			spec.efficiency
		]
	}));
	const facets = [
		facet('driveClass', `E2e${spec.class}`, `Example ${spec.class.toLowerCase()}`),
		facet('propellant', spec.propellant, spec.propellant),
		facet('requiredPowerPlant', plant.class, plant.label)
	];
	const [first] = variants;
	return item(first.key, title, unlock, facets, first.cells, { variants, plant, ...more });
}

const DRIVES: Table = {
	columns: [
		column('thrust', 'Thrust', 'newton', 'N', 'higher', 'Total of all thrusters'),
		column('exhaustVelocity', 'Exhaust velocity', 'kmPerSecond', 'km/s', 'higher'),
		column('requiredPower', 'Required power', 'gigawatt', 'GW', 'neutral', 'For all thrusters.'),
		efficiency
	],
	items: [
		drive('Spark', 'Example Spark Drive', STARTING, {
			class: 'Chemical',
			propellant: 'Water',
			plant: 'any',
			thrusters: [1, 2, 6],
			thrust: 900_000,
			velocity: 4,
			power: 0,
			efficiency: 0.9
		}),
		drive('Torch', 'Example Torch Drive', BY_TORCH, {
			class: 'Torch',
			propellant: 'Hydrogen',
			plant: 'fusion',
			thrusters: [1, 2, 6],
			thrust: 120_000,
			velocity: 250,
			power: 3,
			efficiency: 0.8
		}),
		// The same project as the Torch Drive: planning one plans both.
		drive('Ember', 'Example Ember Drive', BY_TORCH, {
			class: 'Torch',
			propellant: 'Water',
			plant: 'any',
			thrusters: [1, 2],
			thrust: 200_000,
			velocity: 90,
			power: 1.5,
			efficiency: 0.7
		}),
		drive('Ring', 'Example Ring Drive with an Uncommonly Long Descriptive Name', BY_RING, {
			class: 'Exotic',
			propellant: 'Hydrogen',
			plant: 'unclear',
			thrusters: [1],
			thrust: 50_000,
			velocity: 400,
			power: 'missing',
			efficiency: 'missing'
		}),
		drive(
			'Elan',
			'Example Élan Drive',
			{ kind: 'unavailable', project: null, reason: 'otherFaction' },
			{
				class: 'Torch',
				propellant: 'Hydrogen',
				plant: 'fusion',
				thrusters: [1],
				thrust: 150_000,
				velocity: 260,
				power: 4,
				efficiency: 0.85
			}
		),
		drive(
			'Typo',
			'Example Typo Drive',
			{ kind: 'unknown', reason: 'missingProject' },
			{
				class: 'Chemical',
				propellant: 'Water',
				plant: 'any',
				thrusters: [1],
				thrust: 300_000,
				velocity: 'missing',
				power: 0,
				efficiency: 0.5
			}
		),
		// Its project is a spoiler: listed, with the unlock concealed.
		drive('Hush', 'Example Quiet Drive', BY_HUSH, {
			class: 'Exotic',
			propellant: 'Hydrogen',
			plant: 'fusion',
			thrusters: [1],
			thrust: 80_000,
			velocity: 600,
			power: 5,
			efficiency: 0.95
		}),
		drive(
			'Phantom',
			'Example Phantom Drive',
			{ kind: 'unavailable', project: null, reason: 'otherSide' },
			{
				class: 'Exotic',
				propellant: 'Hydrogen',
				plant: 'fusion',
				thrusters: [1],
				thrust: 5_000_000,
				velocity: 9000,
				power: 50,
				efficiency: 0.99
			},
			{ spoiler: true }
		)
	]
};

const plant = (name: string, title: string, unlock: ItemUnlock, cells: EquipmentCell[]) =>
	item(
		plantKey(name),
		title,
		unlock,
		[
			name === 'Starter'
				? facet('powerPlantClass', 'E2eStarter', 'Example starter plant')
				: facet('powerPlantClass', 'E2eFusion', 'Example fusion plant')
		],
		cells
	);

const POWER_PLANTS: Table = {
	columns: [
		column('specificMass', 'Mass per power', 'tonnePerGigawatt', 't/GW', 'lower'),
		efficiency,
		column('maxOutput', 'Max output to drive', 'gigawatt', 'GW', 'higher'),
		crew
	],
	items: [
		plant('Starter', 'Example Starter Plant', STARTING, [900, 0.3, 10, 4]),
		plant('Ring', 'Example Ring Reactor', BY_RING, [40, 0.8, 100, 12]),
		plant('Hush', 'Example Quiet Reactor', BY_HUSH, [5, 0.97, 900, 0])
	]
};

// ---- the other ship systems ----

const radiatorType = (value: string) => facet('radiatorType', value, value);

const RADIATORS: Table = {
	columns: [
		column('specificMass', 'Mass per waste heat', 'tonnePerGigawatt', 't/GW', 'lower'),
		column('vulnerability', 'Vulnerability when deployed', 'none', '', 'lower'),
		crew
	],
	items: [
		item('TIRadiatorTemplate:E2eFin', 'Example Fin', STARTING, [radiatorType('Fin')], [400, 3, 0]),
		item(
			'TIRadiatorTemplate:E2eRing',
			'Example Ring Radiator',
			BY_RING,
			[radiatorType('Droplet')],
			[60, 1, 2]
		)
	]
};

const BATTERIES: Table = {
	columns: [
		column('capacity', 'Capacity', 'gigajoule', 'GJ', 'higher'),
		column('rechargeRate', 'Recharge rate', 'gigawatt', 'GW', 'higher'),
		column('mass', 'Mass', 'tonne', 't', 'lower')
	],
	items: [
		item('TIBatteryTemplate:E2eCell', 'Example Cell', STARTING, [], [2, 0.01, 20]),
		item('TIBatteryTemplate:E2eTorch', 'Example Torch Capacitor', BY_TORCH, [], [30, 'missing', 25])
	]
};

const ARMOR: Table = {
	columns: [
		column('massPerPoint', 'Mass per point and spot', 'kilogram', 'kg', 'lower'),
		column('thicknessPerPoint', 'Thickness per point', 'centimetre', 'cm', 'lower'),
		column('laserResistance', 'Laser resistance', 'fraction', '', 'higher')
	],
	items: [
		item('TIShipArmorTemplate:E2ePlate', 'Example Plate', STARTING, [], [3, 8, 0]),
		item('TIShipArmorTemplate:E2eWeave', 'Example Weave', BY_RING, [], [0.5, 4, 0.25])
	]
};

// ---- weapons ----

const damage = column('damage', 'Damage', 'megajoule', 'MJ', 'higher');
const mass = column('mass', 'Mass', 'tonne', 't', 'lower');
const targetingRange = column('targetingRange', 'Targeting range', 'kilometre', 'km', 'higher');
const cooldown = column('cooldown', 'Cooldown', 'second', 's', 'lower');
const muzzle = column('muzzleVelocity', 'Muzzle velocity', 'kmPerSecond', 'km/s', 'higher');
const magazine = column('magazine', 'Magazine', 'none', '', 'higher');

const SLOTS = { hull: facet('slot', 'hull', 'Hull'), nose: facet('slot', 'nose', 'Nose') };
const ATTACK = facet('mode', 'attack', 'Attack');
const DEFENSE = facet('mode', 'defense', 'Defense');

/** A class with a small weapon from the start and a big one behind research. */
const weapons = (
	template: string,
	noun: string,
	unlock: ItemUnlock,
	columns: EquipmentColumn[],
	small: EquipmentCell[],
	big: EquipmentCell[],
	extra: [small: EquipmentFacetValue[], big: EquipmentFacetValue[]] = [[], []]
): Table => ({
	columns: [damage, mass, ...columns, targetingRange, cooldown],
	items: [
		item(
			`${template}:E2eSmall`,
			`Example Small ${noun}`,
			STARTING,
			[...extra[0], SLOTS.hull, ATTACK, DEFENSE],
			small
		),
		item(
			`${template}:E2eBig`,
			`Example Big ${noun}`,
			unlock,
			[...extra[1], SLOTS.nose, ATTACK],
			big
		)
	]
});

const LASERS = weapons(
	'TILaserWeaponTemplate',
	'Laser',
	BY_TORCH,
	[efficiency, column('wavelength', 'Wavelength', 'nanometre', 'nm', 'neutral')],
	[10, 20, 0.2, 1000, 300, 10],
	[80, 90, 0.4, 400, 900, 20]
);

const MAGNETIC_GUNS = weapons(
	'TIMagneticGunTemplate',
	'Railgun',
	BY_RING,
	[muzzle, magazine, efficiency],
	[15, 30, 3, 200, 0.3, 400, 12],
	[120, 150, 9, 80, 0.5, 800, 30]
);

const GUNS = weapons(
	'TIGunTemplate',
	'Autocannon',
	BY_RING,
	[muzzle, magazine],
	[1, 10, 1, 900, 100, 2],
	[6, 40, 1.5, 300, 200, 6]
);

const MISSILES = weapons(
	'TIMissileTemplate',
	'Missile',
	BY_TORCH,
	[column('deltaV', 'Delta-v', 'kmPerSecond', 'km/s', 'higher'), magazine],
	[50, 30, 2, 16, 500, 30],
	['missing', 80, 5, 4, 1000, 60],
	[[facet('warhead', 'Explosive', 'Explosive')], [facet('warhead', 'Nuclear', 'Nuclear')]]
);

const PARTICLE_WEAPONS = weapons(
	'TIParticleWeaponTemplate',
	'Particle Beam',
	BY_TORCH,
	[
		column('emittance', 'Emittance', 'milliradian', 'mrad', 'lower'),
		column('doublingRange', 'Spot doubling range', 'kilometre', 'km', 'higher')
	],
	[20, 60, 'notApplicable', 100, 300, 15],
	[90, 140, 0.002, 'notApplicable', 700, 25],
	[[facet('dispersion', 'Charged', 'Charged')], [facet('dispersion', 'Neutral', 'Neutral')]]
);

const PLASMA_WEAPONS = weapons(
	'TIPlasmaWeaponTemplate',
	'Plasma Gun',
	BY_TORCH,
	[muzzle, column('chargingEnergy', 'Charging energy', 'gigajoule', 'GJ', 'lower')],
	[40, 70, 20, 0.1, 200, 20],
	[200, 160, 60, 0.5, 400, 40]
);

// ---- hab modules ----

const income = (key: string, label: string) => column(key, label, 'perMonth', '/month', 'higher');

/** More columns than a table shows by default (`usefulColumns`), most of them without effect. */
const HAB_COLUMNS = [
	column('power', 'Power', 'megawatt', 'MW', 'higher', 'Negative consumes.'),
	column('missionControl', 'Mission control', 'none', '', 'higher', 'Negative consumes'),
	column('mass', 'Base mass', 'tonne', 't', 'lower'),
	column('buildTime', 'Build time', 'day', 'days', 'lower'),
	crew,
	column('constructionTime', 'Construction time', 'multiplier', '×', 'lower', '1 has no effect'),
	column('miningOutput', 'Mining output', 'multiplier', '×', 'higher'),
	column('projectSlots', 'Project slots', 'none', '', 'higher'),
	income('incomeMoney', 'Money'),
	income('incomeInfluence', 'Influence'),
	income('incomeOps', 'Operations'),
	income('incomeBoost', 'Boost'),
	income('incomeResearch', 'Research'),
	income('incomeWater', 'Water'),
	income('incomeVolatiles', 'Volatiles'),
	income('incomeMetals', 'Metals'),
	income('incomeNobles', 'Noble metals'),
	income('incomeFissiles', 'Fissiles')
];

/** Cells of the columns named; the rest are at "no effect". */
const habCells = (values: Record<string, EquipmentCell>) =>
	HAB_COLUMNS.map(
		({ key }) =>
			values[key] ?? (key === 'miningOutput' ? 'notApplicable' : key === 'constructionTime' ? 1 : 0)
	);

const habFacets = (value: string, label: string, tier: number) => [
	facet('function', value, label),
	facet('tier', String(tier), `Tier ${tier}`)
];

const LAB = 'TIHabModuleTemplate:E2eLab';

const HAB_MODULES: Table = {
	columns: HAB_COLUMNS,
	items: [
		item(
			LAB,
			'Example Lab',
			STARTING,
			habFacets('research', 'Research', 1),
			habCells({ power: -5, mass: 100, buildTime: 30, crew: 5, incomeResearch: 10 })
		),
		item(
			'TIHabModuleTemplate:E2eRingLab',
			'Example Ring Lab',
			BY_RING,
			habFacets('research', 'Research', 2),
			habCells({ power: -20, mass: 500, buildTime: 90, crew: 25, incomeResearch: 60 }),
			{ upgradesFrom: LAB }
		),
		item(
			'TIHabModuleTemplate:E2eMine',
			'Example Mine',
			BY_TORCH,
			habFacets('mining', 'Mining', 1),
			habCells({ power: -10, mass: 200, buildTime: 45, crew: 8, miningOutput: 1.5 })
		),
		item(
			'TIHabModuleTemplate:E2eWreck',
			'Example Wreck',
			{ kind: 'notBuildable' },
			habFacets('core', 'Core', 1),
			habCells({ mass: 'missing' })
		)
	]
};

export const TABLES: Record<EquipmentCategory, Table> = {
	drive: DRIVES,
	powerPlant: POWER_PLANTS,
	radiator: RADIATORS,
	battery: BATTERIES,
	armor: ARMOR,
	laser: LASERS,
	magneticGun: MAGNETIC_GUNS,
	gun: GUNS,
	missile: MISSILES,
	particleWeapon: PARTICLE_WEAPONS,
	plasmaWeapon: PLASMA_WEAPONS,
	habModule: HAB_MODULES
};
