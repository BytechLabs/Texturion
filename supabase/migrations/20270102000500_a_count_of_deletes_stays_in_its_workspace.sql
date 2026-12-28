-- This table's migration has a later number than the rule's (D320), so on a new
-- database the table isn't there yet when the rule goes over all of them.
select public.keep_in_company('public.delete_counts');
