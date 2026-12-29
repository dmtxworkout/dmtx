-- Each button of the brand has its own shape and text, which the two shared.
UPDATE "brand_settings"
SET "brand" = jsonb_set(
  "brand",
  '{button}',
  jsonb_build_object(
    'primary', ("brand"->'button') - 'primary' - 'secondary' || ("brand"->'button'->'primary'),
    'secondary', ("brand"->'button') - 'primary' - 'secondary' || ("brand"->'button'->'secondary')
  )
)
WHERE "brand"->'button' ? 'radius';
