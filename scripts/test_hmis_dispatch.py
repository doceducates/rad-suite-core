import sqlite3, requests, json

conn = sqlite3.connect(r'd:\Projects\Rad-Reporting\rad-suite-core\radsuite.db')
conn.row_factory = sqlite3.Row
c = conn.cursor()

c.execute("SELECT id, name, hmis_hospital_id, hmis_username, hmis_reporting_doctor_name, (hmis_password IS NOT NULL) as has_pass FROM users WHERE id = 'usr_admin_mudassir'")
user = dict(c.fetchone())
print('User HMIS config:', user)

# Let's inspect our 16 cases and see which ones have hmis_investigation_id, mrn, accession
c.execute("""
    SELECT s.accession_number, p.mr_number, p.full_name, s.scan_type, s.modality, s.body_part,
           s.hmis_investigation_id, s.hmis_cpt, s.hmis_status,
           r.technique, r.findings, r.impression, r.clinical_history
    FROM studies s
    JOIN patients p ON s.patient_id = p.id
    JOIN reports r ON r.study_id = s.id
    WHERE s.accession_number IN (
        '192611004668', '192611004642', '192611004644', '192611004635', '192611004727',
        '192611004877', '192611004833', '192611004834', '192611004852', '192611004964',
        '192611004959', '192611004945', '192611004970', '192611004798', '192611004898',
        '192611004920'
    )
""")
cases = [dict(row) for row in c.fetchall()]
print(f'Total cases ready for HMIS draft: {len(cases)}')
for cs in cases:
    print(f"  {cs['full_name']} | Acc: {cs['accession_number']} | MRN: {cs['mr_number']} | InvID: {cs['hmis_investigation_id']} | Status: {cs['hmis_status']}")

conn.close()
