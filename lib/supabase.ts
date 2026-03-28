import { createClient } from '@supabase/supabase-js'

const supabaseUrl = 'https://sgetilxltiyiblsxnadm.supabase.co'
const supabaseAnonKey = 'sb_publishable_4lrfmlDaSuYQ5K_Yfmr0Zg_muPfSp_7'

export const supabase = createClient(supabaseUrl, supabaseAnonKey)