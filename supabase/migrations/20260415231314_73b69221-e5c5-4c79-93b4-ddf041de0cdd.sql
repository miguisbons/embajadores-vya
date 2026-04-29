-- Delete all subaccounts incorrectly assigned to Ronal except his original "ronal" subaccount
DELETE FROM public.ghl_subaccounts 
WHERE user_id = '7d59e8d9-23ec-489a-87b6-02c5a804bc79' 
AND id != '71a90882-9518-4a1b-a510-01fd5125c083';