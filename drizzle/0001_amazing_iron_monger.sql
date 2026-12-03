CREATE TABLE `qingbao_activity` (
	`owner` text NOT NULL,
	`document_id` text NOT NULL,
	`version` integer NOT NULL,
	`data` text NOT NULL,
	PRIMARY KEY(`owner`, `document_id`)
);
