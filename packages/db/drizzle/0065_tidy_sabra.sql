CREATE TABLE "exercise_alternatives" (
	"exercise_id" uuid NOT NULL,
	"alternative_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "exercise_alternatives_exercise_id_alternative_id_pk" PRIMARY KEY("exercise_id","alternative_id")
);
--> statement-breakpoint
ALTER TABLE "exercise_alternatives" ADD CONSTRAINT "exercise_alternatives_exercise_id_exercises_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."exercises"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exercise_alternatives" ADD CONSTRAINT "exercise_alternatives_alternative_id_exercises_id_fk" FOREIGN KEY ("alternative_id") REFERENCES "public"."exercises"("id") ON DELETE cascade ON UPDATE no action;