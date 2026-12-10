-- (a) Pending transfers that have been waiting for more than one hour.
SELECT t.id, c.name AS customer_name, r.name AS recipient_name,
       t.amount, t.fee, t.total, t.created_at
FROM transfers AS t
JOIN customers AS c ON c.id = t.customer_id
JOIN recipients AS r ON r.id = t.recipient_id
WHERE t.status = 'PENDING'
  AND t.created_at < now() - interval '1 hour'
ORDER BY t.created_at;

-- (b) Amount and fee totals per customer for the current calendar month.
SELECT c.id, c.name,
       COALESCE(SUM(t.amount), 0.00) AS total_amount,
       COALESCE(SUM(t.fee), 0.00) AS total_fees
FROM customers AS c
LEFT JOIN transfers AS t
  ON t.customer_id = c.id
 AND t.created_at >= date_trunc('month', CURRENT_TIMESTAMP)
 AND t.created_at < date_trunc('month', CURRENT_TIMESTAMP) + interval '1 month'
GROUP BY c.id, c.name
ORDER BY total_amount DESC, c.name;

-- (c) Customers who have never sent a transfer.
SELECT c.id, c.name, c.email
FROM customers AS c
WHERE NOT EXISTS (
    SELECT 1
    FROM transfers AS t
    WHERE t.customer_id = c.id
)
ORDER BY c.name;
