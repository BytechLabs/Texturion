-- A voicemail is an MP3 of two minutes at most (the recording limit in
-- apps/api/src/calls/runtime.ts), so 10 MB leaves room for any bit rate.
update storage.buckets
   set file_size_limit = 10485760,
       allowed_mime_types = array['audio/mpeg']
 where id = 'voicemails';

-- An export is stored as spreadsheet parts of a thousand rows, plus the usage page
-- (apps/api/src/workspace/export.ts). The zip a customer downloads is put together
-- while it downloads and is never stored here.
update storage.buckets
   set file_size_limit = 104857600,
       allowed_mime_types = array['text/csv', 'text/html']
 where id = 'exports';
