import type { AnatomicalStructure, AnatomicalSystemId, AnatomicalRegionId } from './schema';
import extractedRaw from './extracted_structures.json';

interface RawItem {
  slug: string;
  name: string;
  bundle: string;
}

function inferSystem(name: string): AnatomicalSystemId {
  const n = name.toLowerCase();
  if (n.includes('muscle') || n.includes('head of') || n.includes('brevis') || n.includes('longus') || n.includes('tendon')) return 'muscular';
  if (n.includes('artery') || n.includes('vein') || n.includes('aorta') || n.includes('atrium') || n.includes('ventricle') || n.includes('valve')) return 'circulatory';
  if (n.includes('nerve') || n.includes('plexus') || n.includes('cortex') || n.includes('ganglion') || n.includes('thalamus')) return 'nervous';
  if (n.includes('bone') || n.includes('spine') || n.includes('vertebra') || n.includes('femur') || n.includes('tibia') || n.includes('process') || n.includes('fossa')) return 'skeletal';
  if (n.includes('lung') || n.includes('bronchus') || n.includes('trachea') || n.includes('larynx') || n.includes('pharynx')) return 'respiratory';
  if (n.includes('stomach') || n.includes('colon') || n.includes('liver') || n.includes('pancreas') || n.includes('esophagus') || n.includes('ileum')) return 'digestive';
  if (n.includes('kidney') || n.includes('ureter') || n.includes('bladder') || n.includes('urethra')) return 'urinary';
  if (n.includes('lymph') || n.includes('node') || n.includes('spleen') || n.includes('thymus') || n.includes('duct')) return 'lymphatic';
  if (n.includes('ovary') || n.includes('testis') || n.includes('uterus') || n.includes('prostate')) return 'reproductive';
  if (n.includes('thyroid') || n.includes('pituitary') || n.includes('adrenal')) return 'endocrine';
  return 'skeletal';
}

function inferRegion(name: string): AnatomicalRegionId {
  const n = name.toLowerCase();
  if (n.includes('cranial') || n.includes('facial') || n.includes('head') || n.includes('neck') || n.includes('nasal') || n.includes('ocular') || n.includes('mandible') || n.includes('skull')) return 'head_neck';
  if (n.includes('thorac') || n.includes('rib') || n.includes('sternum') || n.includes('pectoral') || n.includes('cardiac') || n.includes('lung')) return 'thorax';
  if (n.includes('abdomin') || n.includes('gastric') || n.includes('hepatic') || n.includes('lumbar') || n.includes('celiac')) return 'abdomen';
  if (n.includes('pelvi') || n.includes('iliac') || n.includes('sacrum') || n.includes('pubic') || n.includes('ischium')) return 'pelvis';
  if (n.includes('vertebra') || n.includes('spinal') || n.includes('cervical') || n.includes('atlas') || n.includes('axis')) return 'spine';
  if (n.includes('brachial') || n.includes('arm') || n.includes('hand') || n.includes('radial') || n.includes('ulnar') || n.includes('scapula') || n.includes('clavicle') || n.includes('finger') || n.includes('pollicis')) return 'upper_extremity';
  return 'lower_extremity';
}

export class AnatomicalDictionary {
  private static structures: AnatomicalStructure[] = [];
  private static lookupMap: Map<string, AnatomicalStructure> = new Map();

  static initialize(): void {
    if (this.structures.length > 0) return;

    const rawList = extractedRaw as RawItem[];
    this.structures = rawList.map((item, index) => {
      const system = inferSystem(item.name);
      const region = inferRegion(item.name);
      const struct: AnatomicalStructure = {
        id: `fma_${10000 + index}`,
        slug: item.slug,
        name: item.name,
        latinName: `Terminologia Anatomica: ${item.name}`,
        system,
        region,
        description: `${item.name} is a key anatomical structure of the ${system} system within the ${region} region.`,
        modelMeshId: `mesh_${item.slug}`,
      };
      this.lookupMap.set(struct.id, struct);
      this.lookupMap.set(struct.slug, struct);
      return struct;
    });
  }

  static getAll(): AnatomicalStructure[] {
    this.initialize();
    return this.structures;
  }

  static getById(id: string): AnatomicalStructure | undefined {
    this.initialize();
    return this.lookupMap.get(id);
  }

  static search(query: string, limit = 20): AnatomicalStructure[] {
    this.initialize();
    const q = query.toLowerCase().trim();
    if (!q) return this.structures.slice(0, limit);
    return this.structures
      .filter((s) => s.name.toLowerCase().includes(q) || s.slug.includes(q))
      .slice(0, limit);
  }

  static getBySystem(system: AnatomicalSystemId): AnatomicalStructure[] {
    this.initialize();
    return this.structures.filter((s) => s.system === system);
  }

  static getByRegion(region: AnatomicalRegionId): AnatomicalStructure[] {
    this.initialize();
    return this.structures.filter((s) => s.region === region);
  }
}
