-- Idempotent schema for the contacts database (MySQL)
CREATE TABLE IF NOT EXISTS contacts (
    contact_id    CHAR(36)        NOT NULL PRIMARY KEY,
    cognito_sub   VARCHAR(128)    NOT NULL,
    first_name    VARCHAR(100)    NOT NULL,
    last_name     VARCHAR(100)    NOT NULL,
    email         VARCHAR(254)    NOT NULL,
    phone         VARCHAR(30)     NULL,
    s3_image_key  VARCHAR(512)    NOT NULL,
    created_at    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uix_contacts_cognito_sub (cognito_sub)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
