# Cross-Sectional Anatomy Atlas & Self-Quiz Plugin

## Overview
This proprietary commercial plugin provides high-resolution, multi-planar cross-sectional anatomical imaging (axial, coronal, sagittal) with 15,000+ normalized structure pinpoints, scout lines, and color-coded segmentation layer masks across 49 clinical modules.

## Features
- **49 Anatomical Modules**: Covering Head & Neck, Thorax, Abdomen, Pelvis, Spine, Upper Extremity, and Lower Extremity.
- **Dual Nomenclature**: Toggle between standardized English and Latin (*Terminologia Anatomica*).
- **Interactive Self-Quiz & Target Challenge**: Flashcard mode masking pins into `[ ? ]` badges for training and active recall.
- **Dynamic Slot Contributions**:
  - `navigation:sidebar`: Injects the "Anatomy Atlas" link dynamically into the Rad Suite sidebar.
  - `workstation:tab`: Injects the "Atlas Reference" companion tab into the live diagnostic reporting workspace.

## Regional Subscription Tiers
1. **Neuro / Spine Resident Tier (`resident_neuro`)**:
   - Head & Neck (14 modules)
   - Spine (5 modules)
2. **Body / MSK Resident Tier (`resident_body`)**:
   - Thorax, Abdomen, Pelvis, Limbs (30 modules)
3. **Full Access Fellow Tier (`fellow_unlimited`)**:
   - Complete 49-module cross-sectional library + Self-Quiz suite + Segmentation masks.

## Packaging & Distribution
To package this plugin for client distribution:
```bash
zip -r plugin-anatomy-atlas.zip manifest.json package.json README.md
```
Admins can upload `plugin-anatomy-atlas.zip` via **Settings -> Plugins & Modules** in Rad Suite.
