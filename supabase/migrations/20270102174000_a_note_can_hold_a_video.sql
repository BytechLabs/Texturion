-- D343: a note can hold a short video, for a noise or a leak a photo can't show.
-- Every other type, the 25 MB and the private bucket stay as they are.
update storage.buckets
set allowed_mime_types = allowed_mime_types || array['video/mp4', 'video/quicktime', 'video/3gpp']
where id = 'attachments'
  and not allowed_mime_types @> array['video/mp4', 'video/quicktime', 'video/3gpp'];
