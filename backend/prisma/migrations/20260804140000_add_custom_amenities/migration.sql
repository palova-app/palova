-- Services propres au club (hors catalogue AMENITY_KEYS) : [{ label, icon }].
ALTER TABLE "clubs" ADD COLUMN IF NOT EXISTS "custom_amenities" JSONB NOT NULL DEFAULT '[]'::jsonb;
