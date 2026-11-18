import sqlite3, html, re

def clean_text(html_text):
    if not html_text:
        return ""
    text = re.sub(r'</?(li|p|h3|strong|span|em|ul)[^>]*>', ' ', html_text)
    text = html.unescape(text)
    lines = [line.strip() for line in text.split('\n') if line.strip()]
    return ' '.join(lines)

conn = sqlite3.connect(r'd:\Projects\Rad-Reporting\rad-suite-core\radsuite.db')
c = conn.cursor()

c.execute('''
    SELECT s.accession_number, p.full_name, p.age, p.gender, s.scan_type,
           r.clinical_history, r.findings, r.impression
    FROM reports r
    JOIN studies s ON r.study_id = s.id
    JOIN patients p ON s.patient_id = p.id
    WHERE r.updated_at >= '2026-11-17' OR s.accession_number = 'ACC-1920231089891'
    ORDER BY p.full_name ASC
''')
rows = c.fetchall()

print(f"Total active reports to audit: {len(rows)}\n")

for r in rows:
    acc, name, age, gender, scan, hist, find, imp = r
    print(f"==================================================")
    print(f"Patient: {name} ({age}Y {gender}) | Acc: {acc}")
    print(f"Scan: {scan}")
    print(f"History: {hist}")
    print(f"Findings: {clean_text(find)}")
    print(f"Impression: {clean_text(imp)}")
    print(f"==================================================\n")

conn.close()
