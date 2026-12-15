-- AI assistant audit trail. The assistant is read-only and uses server-owned,
-- parameterised queries; it never executes user supplied SQL.
CREATE TABLE IF NOT EXISTS assistant_conversations (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT NULL,
  customer_id BIGINT NULL,
  role_name VARCHAR(40) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_assistant_conversations_user (user_id, created_at),
  INDEX idx_assistant_conversations_customer (customer_id, created_at)
);

CREATE TABLE IF NOT EXISTS assistant_messages (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  conversation_id BIGINT NOT NULL,
  sender ENUM('user','assistant') NOT NULL,
  message TEXT NOT NULL,
  intent_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_assistant_messages_conversation FOREIGN KEY (conversation_id) REFERENCES assistant_conversations(id) ON DELETE CASCADE
);
