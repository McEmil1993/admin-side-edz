-- Fish2Dish: four additional disease reference entries.
-- MariaDB / MySQL. Select the actual Fish2Dish database in phpMyAdmin first.
-- Writes ONLY to the existing admin draft; does not change published releases.
-- Back up the database first. Existing entries with the same ID are preserved.
-- Requires the updated admin/backend with diseaseSchema support.
-- Verify draft_catalog id=1 exists before running.
SELECT id, JSON_VALID(body) AS valid_catalog FROM draft_catalog WHERE id=1;

START TRANSACTION;
SELECT id FROM draft_catalog WHERE id=1 FOR UPDATE;

UPDATE draft_catalog
SET body = JSON_SET(body, '$.diseases', JSON_ARRAY())
WHERE id=1 AND JSON_EXTRACT(body, '$.diseases') IS NULL;

-- Anchorworm Infestation
UPDATE draft_catalog
SET body = JSON_ARRAY_APPEND(body, '$.diseases', JSON_OBJECT(
      'id', 'anchorworm-infestation',
      'name', 'Anchorworm Infestation',
      'category', 'Parasitic',
      'symptoms', 'Thread-like parasites attached to the skin or fins, with inflammation at attachment sites. Secondary bacterial infections may develop.',
      'cause', 'Lernaea species, parasitic crustaceans affecting freshwater fish, including common carp.',
      'management', 'Ask a fish-health professional to confirm identification. Management must address parasites on fish and stages in the environment. Treatment depends on species, culture system and approved products. Quarantine incoming fish.',
      'source', 'https://ask.ifas.ufl.edu/publication/FA185',
      'image', 'assets/client-backgrounds/client-library-disease.png'
    ))
WHERE id=1 AND JSON_TYPE(JSON_EXTRACT(body, '$.diseases'))='ARRAY'
  AND JSON_SEARCH(body, 'one', 'anchorworm-infestation', NULL, '$.diseases[*].id') IS NULL;

-- Fish Louse Infestation
UPDATE draft_catalog
SET body = JSON_ARRAY_APPEND(body, '$.diseases', JSON_OBJECT(
      'id', 'fish-louse-infestation',
      'name', 'Fish Louse Infestation',
      'category', 'Parasitic',
      'symptoms', 'Flattened parasites may be visible moving on the skin or fins. Feeding can damage tissue and irritate attachment areas.',
      'cause', 'Argulus species, external crustacean parasites that feed on fish. Some stages can survive away from the host.',
      'management', 'Obtain professional confirmation. Control must consider parasites on fish and eggs or other stages in the environment. Treatment selection and duration depend on parasite life cycle and fish species.',
      'source', 'https://ask.ifas.ufl.edu/publication/FA184',
      'image', 'assets/client-backgrounds/client-library-disease.png'
    ))
WHERE id=1 AND JSON_TYPE(JSON_EXTRACT(body, '$.diseases'))='ARRAY'
  AND JSON_SEARCH(body, 'one', 'fish-louse-infestation', NULL, '$.diseases[*].id') IS NULL;

-- Streptococcosis
UPDATE draft_catalog
SET body = JSON_ARRAY_APPEND(body, '$.diseases', JSON_OBJECT(
      'id', 'streptococcosis',
      'name', 'Streptococcosis',
      'category', 'Bacterial',
      'symptoms', 'Abnormal swimming, loss of balance, eye changes and increased mortality may occur. Signs overlap with other diseases and require diagnostic testing.',
      'cause', 'Infection with Streptococcus species or related bacteria. Tilapia and several other fish groups can be affected.',
      'management', 'Seek laboratory diagnosis promptly. Review water quality, stocking and handling stress. Antibiotic treatment must be selected by a qualified professional and comply with food-fish regulations.',
      'source', 'https://ask.ifas.ufl.edu/publication/FA057',
      'image', 'assets/client-backgrounds/client-library-disease.png'
    ))
WHERE id=1 AND JSON_TYPE(JSON_EXTRACT(body, '$.diseases'))='ARRAY'
  AND JSON_SEARCH(body, 'one', 'streptococcosis', NULL, '$.diseases[*].id') IS NULL;

-- Columnaris Disease
UPDATE draft_catalog
SET body = JSON_ARRAY_APPEND(body, '$.diseases', JSON_OBJECT(
      'id', 'columnaris-disease',
      'name', 'Columnaris Disease',
      'category', 'Bacterial',
      'symptoms', 'Skin or gill lesions and damaged tissue may occur. Gill involvement can be serious and losses may develop rapidly. Appearance alone cannot confirm columnaris.',
      'cause', 'Bacteria associated with columnaris, commonly described as Flavobacterium columnare. Warmwater fish including tilapia, carp and catfish groups may be affected.',
      'management', 'Arrange examination of affected skin or gill tissue by a fish-health professional. Review water conditions and husbandry promptly. Treatment should follow diagnostic findings and food-fish requirements.',
      'source', 'https://www.msdvetmanual.com/exotic-and-laboratory-animals/aquarium-fish/bacterial-diseases-of-fish',
      'image', 'assets/client-backgrounds/client-library-disease.png'
    ))
WHERE id=1 AND JSON_TYPE(JSON_EXTRACT(body, '$.diseases'))='ARRAY'
  AND JSON_SEARCH(body, 'one', 'columnaris-disease', NULL, '$.diseases[*].id') IS NULL;

COMMIT;

SELECT JSON_LENGTH(JSON_EXTRACT(body, '$.diseases')) AS disease_count
FROM draft_catalog WHERE id=1;

-- Next: admin > Fish Diseases: review the entries and replace placeholder photos.
-- Click Publish saved changes for app sync (Fish catalog / Recipes), or edit
-- a disease and use Save & enable app sync. Publication includes the saved draft.
-- Then phone > Sync & storage > Sync now. Do not edit catalogs/release hashes manually.
