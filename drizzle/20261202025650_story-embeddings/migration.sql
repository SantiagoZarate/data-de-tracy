CREATE TABLE `story_embeddings` (
	`story_id` integer NOT NULL,
	`position` integer NOT NULL,
	`source_text` text NOT NULL,
	`embedding` F32_BLOB(1536) NOT NULL,
	CONSTRAINT `story_embeddings_pk` PRIMARY KEY(`story_id`, `position`),
	CONSTRAINT `fk_story_embeddings_story_id_stories_id_fk` FOREIGN KEY (`story_id`) REFERENCES `stories`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TRIGGER story_summary_embedding_update AFTER UPDATE OF summary ON stories
WHEN old.summary IS NOT new.summary
BEGIN
  DELETE FROM story_embeddings WHERE story_id = new.id AND position = 0;
END;
--> statement-breakpoint
CREATE TRIGGER story_transcript_embeddings_update AFTER UPDATE OF transcript ON stories
WHEN old.transcript IS NOT new.transcript
BEGIN
  DELETE FROM story_embeddings WHERE story_id = new.id AND position > 0;
END;
