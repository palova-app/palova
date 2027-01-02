import { redirect } from 'next/navigation';

/** Ancienne adresse : le rang FFT vit maintenant sur la page Niveau. */
export default function MyPadelPage() {
  redirect('/me/niveau?cote=fft');
}
