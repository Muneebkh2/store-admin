import { Route, Routes } from 'react-router-dom';
import CustomerList from './CustomerList';
import CustomerProfile from './CustomerProfile';
import './customers.css';

export default function Customers() {
	return (
		<Routes>
			<Route index element={ <CustomerList /> } />
			<Route path=":id" element={ <CustomerProfile /> } />
		</Routes>
	);
}
